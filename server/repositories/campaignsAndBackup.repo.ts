import crypto from 'node:crypto';
import { supabase } from '../supabaseClient.js';
import type {
  Animal,
  Owner,
  Stallion,
  User,
} from '../../src/types/marisma.js';
import {
  mapAnimalRow,
  mapOwnerRow,
  mapStallionRow,
} from '../mappers.js';
import { isSafeSmtpHost, isSafeAiBaseUrl } from '../services/networkSafety.js';
import {
  toUpperClean,
  toUpperNullable,
  normalizeCapa,
  extractStorageFilename,
  isSafeDocumentUrl,
  sanitizeAnimalDocuments,
  fetchAllPages,
  upsertInBatches,
} from './helpers.js';
import { usersRepo } from './users.repo.js';
import { settingsRepo } from './settings.repo.js';
import { storageRepo } from './storage.repo.js';
import { animalsRepo } from './animals.repo.js';
import { ownersRepo } from './owners.repo.js';
import { stallionsRepo } from './stallions.repo.js';
import { movementsRepo } from './movements.repo.js';
import { auditRepo } from './audit.repo.js';
import { entradasRepo } from './entradas.repo.js';
import {
  sortStallionsForMigration,
  formatStallionMigrationCode,
} from '../../src/utils/campaignMigration.js';

export const campaignsAndBackupRepo = {
  async createCampaignWithMigration(params: {
    nombre: string;
    cloneFromCampaign?: string;
    selectedOwners?: Owner[];
    selectedAnimals?: any[];
    selectedStallions?: any[];
    setActiveImmediately?: boolean;
  }) {
    const {
      nombre,
      cloneFromCampaign,
      selectedOwners,
      selectedAnimals,
      selectedStallions,
      setActiveImmediately,
    } = params;
    const nowIso = new Date().toISOString();

    // 1. Preparar propietarios / ganaderos (respetando array vacío explícito)
    let ownersToInsert: any[] = [];
    const ownerIdByUpperName = new Map<string, string>();
    const mapOwnerForInsert = (ow: Owner) => {
      const id = `own-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const cleanName = toUpperClean(ow.nombreCompleto);
      if (cleanName && !ownerIdByUpperName.has(cleanName)) {
        ownerIdByUpperName.set(cleanName, id);
      }
      return {
        id,
        campana: nombre,
        nombre_completo: ow.nombreCompleto,
        dni_cif: ow.dniCif,
        telefono: ow.telefono || '',
        email: ow.email || '',
        direccion: ow.direccion || '',
        municipio: ow.municipio || 'Hinojos',
        codigo_rega: ow.codigoRega || '',
        asociacion: ow.asociacion || '',
        notas: ow.notas || '',
      };
    };

    if (Array.isArray(selectedOwners)) {
      ownersToInsert = selectedOwners.map(mapOwnerForInsert);
    } else if (cloneFromCampaign) {
      const sourceOwners = await ownersRepo.getOwners(cloneFromCampaign);
      ownersToInsert = sourceOwners.map(mapOwnerForInsert);
    }

    // 2. Preparar sementales explícitos (respetando array vacío explícito)
    let stallionsToProcess: any[] = [];
    if (Array.isArray(selectedStallions)) {
      stallionsToProcess = selectedStallions;
    } else if (cloneFromCampaign) {
      stallionsToProcess = await stallionsRepo.getStallions(cloneFromCampaign);
    }

    const stallionsToInsert: any[] = [];
    const insertedStallionChips = new Set<string>();
    let nextEquinoStallion = 1;
    let nextBovinoStallion = 1;

    const parseStallionDocsJson = (rawDocs: unknown): string => {
      if (typeof rawDocs === 'string') {
        try {
          return JSON.stringify(sanitizeAnimalDocuments(JSON.parse(rawDocs)));
        } catch {
          return JSON.stringify([]);
        }
      }
      return JSON.stringify(sanitizeAnimalDocuments(rawDocs));
    };

    if (stallionsToProcess.length > 0) {
      const sortedStallions = sortStallionsForMigration(stallionsToProcess);
      for (const st of sortedStallions) {
        const stTipo: 'EQUINO' | 'BOVINO' = st.tipo === 'BOVINO' ? 'BOVINO' : 'EQUINO';
        const stIndex = stTipo === 'BOVINO' ? nextBovinoStallion++ : nextEquinoStallion++;
        const targetCode = formatStallionMigrationCode(stTipo, stIndex);
        const propUpper = toUpperClean(st.propietario);
        const chipUpper = toUpperClean(st.identificacionChip ?? st.identificacion_chip);
        if (chipUpper) insertedStallionChips.add(chipUpper);

        stallionsToInsert.push({
          id: `stl-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          campana: nombre,
          tipo: stTipo,
          nombre: toUpperClean(st.nombre),
          plaza_numero: targetCode,
          identificacion_chip: chipUpper,
          ueln: toUpperClean(st.ueln),
          propietario: propUpper,
          owner_id: ownerIdByUpperName.get(propUpper) || null,
          fecha_nacimiento: toUpperClean(st.fechaNacimiento ?? st.fecha_nacimiento),
          capa: normalizeCapa(st.capa),
          estado_aprobacion: st.estadoAprobacion || st.estado_aprobacion || 'AUTORIZADO',
          estado_presencia: (st.estadoPresencia || st.estado_presencia) === 'FUERA' ? 'FUERA' : 'DENTRO',
          numero_yeguas_cubiertas: 0,
          zona_marisma: toUpperClean(st.zonaMarisma ?? st.zona_marisma),
          observaciones: toUpperClean(st.observaciones),
          documentos_json: parseStallionDocsJson(st.documentos ?? st.documentos_json),
          anotaciones_json: JSON.stringify([]),
        });
      }
    }

    // 3. Preparar animales (respetando array vacío explícito)
    let animalsToProcess: any[] = [];
    if (Array.isArray(selectedAnimals)) {
      animalsToProcess = selectedAnimals;
    } else if (cloneFromCampaign) {
      animalsToProcess = await animalsRepo.getAnimals(cloneFromCampaign);
    }

    const animalsToInsert: any[] = [];

    if (animalsToProcess.length > 0) {
      // Ordenación según criterios oficiales municipales:
      // 1º Agrupados por especie (EQUINO antes que BOVINO)
      // 2º Alfabéticamente por el nombre del ganadero titular
      // 3º Por número de plaza / nombre
      const sortedAnimals = [...animalsToProcess].sort((a, b) => {
        if (a.tipo !== b.tipo) return a.tipo === 'EQUINO' ? -1 : 1;
        const propA = (a.propietario || '').trim();
        const propB = (b.propietario || '').trim();
        const compOwner = propA.localeCompare(propB, 'es', { sensitivity: 'base' });
        if (compOwner !== 0) return compOwner;
        const numA = parseInt((String(a.plazaNumero || '').match(/\d+/) || ['0'])[0], 10);
        const numB = parseInt((String(b.plazaNumero || '').match(/\d+/) || ['0'])[0], 10);
        if (numA !== numB) return numA - numB;
        return (a.nombreAnimal || '').localeCompare(b.nombreAnimal || '', 'es', { sensitivity: 'base' });
      });

      let nextEquinoPlaza = 1;
      let nextBovinoPlaza = 1;

      for (const an of sortedAnimals) {
        const newId = `anm-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        const prefix = an.tipo === 'BOVINO' ? 'HIN' : 'HI';
        const plazaIndex = an.tipo === 'BOVINO' ? nextBovinoPlaza++ : nextEquinoPlaza++;
        const targetPlaza = `${prefix}${String(plazaIndex).padStart(3, '0')}`;
        const linkedOwnerId = ownerIdByUpperName.get(toUpperClean(an.propietario)) || null;

        const rastraVal =
          an.mantenerRastra && an.rastra
            ? typeof an.rastra === 'string'
              ? an.rastra
              : JSON.stringify(an.rastra)
            : null;
        const docsVal = an.documentos
          ? typeof an.documentos === 'string'
            ? an.documentos
            : JSON.stringify(an.documentos)
          : JSON.stringify([]);

        animalsToInsert.push({
          id: newId,
          tipo: an.tipo,
          campana: nombre,
          plaza_numero: targetPlaza,
          propietario: an.propietario,
          owner_id: linkedOwnerId,
          finca: an.finca || 'HINOJOS',
          identificacion1: an.identificacion1 || '',
          identificacion2: an.identificacion2 || '',
          nombre_animal: an.tipo === 'BOVINO' ? '' : (an.nombreAnimal || ''),
          sexo: an.sexo || 'H',
          fecha_nacimiento: an.fechaNacimiento || '',
          capa: an.capa || 'TORDO',
          fecha_ultima_revision: null,
          estado_presencia: an.estadoPresencia || 'DENTRO',
          fecha_entrada_marisma: an.fechaEntradaMarisma || null,
          fecha_salida_marisma: null,
          es_semental: an.esSemental ? 1 : 0,
          es_plaza_vacante: an.esPlazaVacante ? 1 : 0,
          animal_anterior_id: an.sourceAnimalId || an.id || null,
          rastra_json: rastraVal,
          documentos_json: docsVal,
          anotaciones_json: JSON.stringify([]),
          creado_en: nowIso,
          actualizado_en: nowIso,
        });

        // Compatibilidad legacy: solo si un animal tenía la casilla antigua es_semental
        // y su microchip no se incluyó ya desde la tabla stallions
        const legacyChip = toUpperClean(an.identificacion1);
        if (an.esSemental && (!legacyChip || !insertedStallionChips.has(legacyChip))) {
          const legacyTipo: 'EQUINO' | 'BOVINO' = an.tipo === 'BOVINO' ? 'BOVINO' : 'EQUINO';
          const legacyIndex = legacyTipo === 'BOVINO' ? nextBovinoStallion++ : nextEquinoStallion++;
          const legacyCode = formatStallionMigrationCode(legacyTipo, legacyIndex);
          if (legacyChip) insertedStallionChips.add(legacyChip);

          stallionsToInsert.push({
            id: `stl-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
            campana: nombre,
            tipo: legacyTipo,
            nombre: toUpperClean(an.nombreAnimal),
            plaza_numero: legacyCode,
            identificacion_chip: legacyChip,
            ueln: toUpperClean(an.identificacion2),
            propietario: toUpperClean(an.propietario),
            owner_id: linkedOwnerId,
            fecha_nacimiento: toUpperClean(an.fechaNacimiento),
            capa: normalizeCapa(an.capa),
            estado_aprobacion: 'AUTORIZADO',
            estado_presencia: 'DENTRO',
            numero_yeguas_cubiertas: 0,
            zona_marisma: '',
            observaciones: 'RENOVACIÓN CAMPAÑA',
            documentos_json: JSON.stringify([]),
            anotaciones_json: JSON.stringify([]),
          });
        }
      }
    }

    // 4. Ejecutar creación + traspaso en una sola transacción SQL (todo o nada)
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('rpc_create_campaign_with_migration', {
      p_nombre: nombre,
      p_activa: setActiveImmediately !== false ? 1 : 0,
      p_owners: ownersToInsert,
      p_animals: animalsToInsert,
      p_stallions: stallionsToInsert,
      p_set_active_setting: setActiveImmediately !== false,
    });
    if (rpcErr) throw rpcErr;

    return {
      success: true,
      activeCampaign: nombre,
      ownersCount: Number(rpcRes?.ownersCount ?? ownersToInsert.length),
      animalsCount: Number(rpcRes?.animalsCount ?? animalsToInsert.length),
      stallionsCount: Number(rpcRes?.stallionsCount ?? stallionsToInsert.length),
    };
  },

  async deleteCampaign(nombre: string): Promise<{ deleted: boolean; nuevaCampanaActiva: string | null }> {
    // 1. Recopilar documentos de la campaña para limpiar en R2 los que no estén referenciados fuera
    const [campAnimals, campStallions, campRemesas] = await Promise.all([
      animalsRepo.getAnimals(nombre).catch(() => []),
      stallionsRepo.getStallions(nombre).catch(() => []),
      entradasRepo.getEntradasRemesas(nombre).catch(() => []),
    ]);

    const candidateFiles = new Set<string>();
    for (const a of campAnimals) {
      for (const doc of a.documentos || []) {
        const clean = extractStorageFilename(doc?.url);
        if (clean) candidateFiles.add(clean);
      }
    }
    for (const s of campStallions) {
      for (const doc of s.documentos || []) {
        const clean = extractStorageFilename(doc?.url);
        if (clean) candidateFiles.add(clean);
      }
    }
    for (const r of campRemesas) {
      const odsFile = extractStorageFilename(r.archivoOdsUrl);
      if (odsFile) candidateFiles.add(odsFile);
      for (const p of r.personas || []) {
        for (const a of p.animales || []) {
          const guiaFile = extractStorageFilename(a.guiaArchivoUrl);
          if (guiaFile) candidateFiles.add(guiaFile);
        }
      }
    }

    // 2. Eliminar campaña y todos sus registros en una única transacción SQL
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('rpc_delete_campaign', {
      p_nombre: nombre,
    });
    if (rpcErr) throw rpcErr;

    // 3. Una vez eliminada en BD, borrar de R2 los archivos que ya no tengan referencias en otras campañas
    for (const file of candidateFiles) {
      await storageRepo.deleteDocumentIfUnreferenced(file).catch(() => {});
    }

    return {
      deleted: Boolean(rpcRes?.deleted ?? true),
      nuevaCampanaActiva: rpcRes?.nuevaCampanaActiva || null,
    };
  },

  async renameCampaign(oldName: string, newName: string) {
    const cleanOld = String(oldName || '').trim();
    const cleanNew = String(newName || '').trim();
    if (!cleanOld || !cleanNew) {
      const err: any = new Error('El nombre actual y el nuevo nombre de la campaña son obligatorios.');
      err.statusCode = 400;
      throw err;
    }
    if (cleanOld === cleanNew) {
      const err: any = new Error('El nuevo nombre de la campaña debe ser distinto al actual.');
      err.statusCode = 400;
      throw err;
    }

    const oldShort = cleanOld.replace(/\b20(\d{2})\b/g, '$1');
    const newShort = cleanNew.replace(/\b20(\d{2})\b/g, '$1');

    const { data: rpcRes, error: rpcErr } = await supabase.rpc('rpc_rename_campaign', {
      p_old_name: cleanOld,
      p_new_name: cleanNew,
      p_old_short: oldShort,
      p_new_short: newShort,
    });

    if (rpcErr) {
      const msg = String(rpcErr.message || '');
      const mappedErr: any = new Error(
        msg
          .replace(/^CAMPANA_NO_ENCONTRADA:\s*/i, '')
          .replace(/^CAMPANA_DUPLICADA:\s*/i, '') || 'Error renombrando la campaña.'
      );
      if (msg.includes('CAMPANA_NO_ENCONTRADA')) mappedErr.statusCode = 404;
      else if (msg.includes('CAMPANA_DUPLICADA')) mappedErr.statusCode = 409;
      throw mappedErr;
    }

    return {
      oldName: cleanOld,
      nuevoNombre: cleanNew,
      ownersUpdated: Number(rpcRes?.ownersUpdated ?? 0),
      animalsUpdated: Number(rpcRes?.animalsUpdated ?? 0),
      stallionsUpdated: Number(rpcRes?.stallionsUpdated ?? 0),
      movementsUpdated: Number(rpcRes?.movementsUpdated ?? 0),
      entradasUpdated: Number(rpcRes?.entradasUpdated ?? 0),
      usersUpdated: Number(rpcRes?.usersUpdated ?? 0),
      settingsUpdated: Number(rpcRes?.settingsUpdated ?? 0),
    };
  },

  // 3. BOOTSTRAP UNIFICADO (B9: soporta carga solo de la campaña activa o todas, con paginación A1)
  async getBootstrap(
    isAdmin: boolean,
    options: { campana?: string; scope?: 'active' | 'all' } = {}
  ) {
    const [campaigns, campaignSaneamientos, activeCampVal, associations, users] = await Promise.all([
      settingsRepo.getCampaigns(),
      settingsRepo.getCampaignSaneamientos(),
      settingsRepo.getSetting('active_campaign'),
      ownersRepo.getAssociations(),
      isAdmin ? usersRepo.getUsers() : Promise.resolve([] as User[]),
    ]);

    const requestedCamp = typeof options.campana === 'string' ? options.campana.trim() : '';
    let effectiveCampaign =
      requestedCamp && campaigns.includes(requestedCamp)
        ? requestedCamp
        : activeCampVal && campaigns.includes(activeCampVal)
        ? activeCampVal
        : campaigns[0] || '2025-2026';

    if (!activeCampVal || !campaigns.includes(activeCampVal)) {
      await settingsRepo.setSetting('active_campaign', effectiveCampaign);
    }

    const effectiveScope: 'active' | 'all' =
      options.scope === 'all' || campaigns.length <= 1 ? 'all' : 'active';
    const campaignFilter = effectiveScope === 'all' ? undefined : effectiveCampaign;

    const [animals, owners, stallions, movements] = await Promise.all([
      animalsRepo.getAnimals(campaignFilter),
      ownersRepo.getOwners(campaignFilter),
      stallionsRepo.getStallions(campaignFilter),
      movementsRepo.getMovements(campaignFilter),
    ]);

    return {
      animals,
      owners,
      associations,
      stallions,
      movements,
      campaigns,
      campaignSaneamientos,
      activeCampaign: effectiveCampaign,
      users,
      scope: effectiveScope,
    };
  },

  // Búsqueda histórica ligera por identificador en otras campañas (B9)
  async lookupHistorical(params: {
    type: 'animal' | 'owner' | 'stallion';
    identifier: string;
    excludeCampana?: string;
  }): Promise<Animal | Owner | Stallion | null> {
    const cleanId = toUpperClean(params.identifier);
    if (!cleanId) return null;

    if (params.type === 'animal') {
      let query = supabase
        .from('animals')
        .select('*')
        .eq('identificacion1', cleanId)
        .order('actualizado_en', { ascending: false })
        .limit(1);
      if (params.excludeCampana) {
        query = query.neq('campana', params.excludeCampana);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data && data.length > 0 ? mapAnimalRow(data[0]) : null;
    }

    if (params.type === 'owner') {
      let query = supabase
        .from('owners')
        .select('*')
        .eq('dni_cif', cleanId)
        .order('campana', { ascending: false })
        .limit(1);
      if (params.excludeCampana) {
        query = query.neq('campana', params.excludeCampana);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data && data.length > 0 ? mapOwnerRow(data[0]) : null;
    }

    let query = supabase
      .from('stallions')
      .select('*')
      .eq('identificacion_chip', cleanId)
      .order('campana', { ascending: false })
      .limit(1);
    if (params.excludeCampana) {
      query = query.neq('campana', params.excludeCampana);
    }
    const { data, error } = await query;
    if (error) throw error;
    return data && data.length > 0 ? mapStallionRow(data[0]) : null;
  },


  // 12. ESTADÍSTICAS, EXPORTACIÓN COMPLETA Y RESTAURACIÓN EN LOTES (A4)
  async getBackupStatsCounts(): Promise<{
    animals: number;
    owners: number;
    movements: number;
    campaigns: number;
    stallions: number;
    users: number;
    auditLogs: number;
    associations: number;
    entradasRemesas: number;
    pigganAnimals: number;
  }> {
    const countTable = async (table: string) => {
      const { count, error } = await supabase
        .from(table)
        .select('*', { count: 'exact', head: true });
      if (error) throw error;
      return count ?? 0;
    };

    const [
      animals,
      owners,
      movements,
      campaigns,
      stallions,
      users,
      auditLogs,
      associations,
      entradasRemesas,
      pigganAnimals,
    ] = await Promise.all([
      countTable('animals'),
      countTable('owners'),
      countTable('movements'),
      countTable('campaigns'),
      countTable('stallions'),
      countTable('users'),
      countTable('audit_logs'),
      countTable('associations'),
      countTable('entradas_remesas'),
      countTable('piggan_animals'),
    ]);

    return {
      animals,
      owners,
      movements,
      campaigns,
      stallions,
      users,
      auditLogs,
      associations,
      entradasRemesas,
      pigganAnimals,
    };
  },

  async getFullBackupData() {
    const [
      animals,
      owners,
      associations,
      movements,
      campaigns,
      campaign_saneamientos,
      stallions,
      users,
      audit,
      settings,
      entradas_remesas,
      entradas_personas,
      entradas_animales,
      piggan_imports,
      piggan_animals,
    ] = await Promise.all([
      animalsRepo.getAnimals(),
      ownersRepo.getOwners(),
      ownersRepo.getAssociations(),
      movementsRepo.getMovements(),
      settingsRepo.getCampaigns(),
      settingsRepo.getCampaignSaneamientos(),
      stallionsRepo.getStallions(),
      usersRepo.getUsers(),
      auditRepo.getAuditLogs(30),
      settingsRepo.getSettings(),
      fetchAllPages<any>((from, to) =>
        supabase.from('entradas_remesas').select('*').order('creado_en', { ascending: false }).order('id', { ascending: true }).range(from, to)
      ),
      fetchAllPages<any>((from, to) =>
        supabase.from('entradas_personas').select('*').order('remesa_id', { ascending: true }).order('orden_fila', { ascending: true }).order('id', { ascending: true }).range(from, to)
      ),
      fetchAllPages<any>((from, to) =>
        supabase.from('entradas_animales').select('*').order('remesa_id', { ascending: true }).order('id', { ascending: true }).range(from, to)
      ),
      fetchAllPages<any>((from, to) =>
        supabase.from('piggan_imports').select('*').order('especie', { ascending: true }).range(from, to)
      ),
      fetchAllPages<any>((from, to) =>
        supabase.from('piggan_animals').select('*').order('especie', { ascending: true }).order('pagina_pdf', { ascending: true }).order('numero_fila', { ascending: true }).order('id', { ascending: true }).range(from, to)
      ),
    ]);

    const safeSettings = { ...settings };
    delete safeSettings['entradas_smtp_pass'];
    delete safeSettings['piggan_ai_api_key'];

    return {
      animals,
      owners,
      associations,
      movements,
      campaigns,
      campaign_saneamientos,
      stallions,
      users,
      audit,
      settings: safeSettings,
      entradas_remesas,
      entradas_personas,
      entradas_animales,
      piggan_imports,
      piggan_animals,
    };
  },

  async restoreFromBackupData(backupData: any): Promise<{
    restoredCounts: Record<string, number>;
  }> {
    if (!backupData || typeof backupData !== 'object') {
      throw new Error('Estructura de datos de copia de seguridad no válida.');
    }

    const counts: Record<string, number> = {
      campaigns: 0,
      associations: 0,
      owners: 0,
      stallions: 0,
      animals: 0,
      movements: 0,
      entradas_remesas: 0,
      entradas_personas: 0,
      entradas_animales: 0,
      piggan_imports: 0,
      piggan_animals: 0,
      settings: 0,
    };

    const nowIso = new Date().toISOString();

    // 1. Campañas (en lotes)
    if (Array.isArray(backupData.campaigns)) {
      const sanMap =
        backupData.campaign_saneamientos && typeof backupData.campaign_saneamientos === 'object'
          ? backupData.campaign_saneamientos
          : {};
      const rows = backupData.campaigns
        .map((c: any) => {
          const nombre = typeof c === 'string' ? c : c?.nombre;
          if (!nombre) return null;
          const sanEntry = sanMap[nombre] || {};
          return {
            nombre,
            activa: 0,
            creado_en: c?.creado_en || nowIso,
            saneamiento1_fecha:
              c?.saneamiento1_fecha ?? c?.saneamiento1Fecha ?? sanEntry?.saneamiento1Fecha ?? sanEntry?.saneamiento1_fecha ?? null,
            saneamiento2_fecha:
              c?.saneamiento2_fecha ?? c?.saneamiento2Fecha ?? sanEntry?.saneamiento2Fecha ?? sanEntry?.saneamiento2_fecha ?? null,
          };
        })
        .filter(Boolean);
      await upsertInBatches('campaigns', rows, { onConflict: 'nombre' });
      counts.campaigns = rows.length;
    }

    // 2. Asociaciones (en lotes)
    if (Array.isArray(backupData.associations)) {
      const rows = backupData.associations
        .filter((a: any) => a && a.id && a.nombre)
        .map((a: any) => ({
          id: a.id,
          nombre: toUpperClean(a.nombre),
          cif: toUpperClean(a.cif),
          creado_en: a.creadoEn || a.creado_en || nowIso,
        }));
      await upsertInBatches('associations', rows, { onConflict: 'id' });
      counts.associations = rows.length;
    }

    // 3. Propietarios (en lotes)
    const ownerIdLookup = new Map<string, string>();
    if (Array.isArray(backupData.owners)) {
      const rows = backupData.owners
        .filter((o: any) => o && o.id && (o.nombreCompleto || o.nombre_completo))
        .map((o: any) => {
          const campanaVal = o.campana || '2025-2026';
          const cleanName = toUpperClean(o.nombreCompleto ?? o.nombre_completo);
          ownerIdLookup.set(`${campanaVal}\0${cleanName}`, o.id);
          return {
            id: o.id,
            campana: campanaVal,
            nombre_completo: cleanName,
            dni_cif: toUpperClean(o.dniCif ?? o.dni_cif),
            telefono: toUpperClean(o.telefono),
            email: String(o.email || '').trim(),
            direccion: toUpperClean(o.direccion),
            municipio: toUpperClean(o.municipio) || 'HINOJOS',
            codigo_rega: toUpperClean(o.codigoRega ?? o.codigo_rega),
            asociacion: toUpperClean(o.asociacion),
            notas: toUpperClean(o.notas),
          };
        });
      await upsertInBatches('owners', rows, { onConflict: 'id' });
      counts.owners = rows.length;
    }

    const parseSafeDocsJson = (rawJson: unknown, fallbackArr: unknown): string => {
      if (typeof rawJson === 'string') {
        try {
          return JSON.stringify(sanitizeAnimalDocuments(JSON.parse(rawJson)));
        } catch {
          return JSON.stringify([]);
        }
      }
      return JSON.stringify(sanitizeAnimalDocuments(fallbackArr));
    };

    const parseSafeNotesJson = (rawJson: unknown, fallbackArr: any[]): string => {
      if (typeof rawJson === 'string') {
        try {
          const parsed = JSON.parse(rawJson);
          if (Array.isArray(parsed)) {
            return JSON.stringify(parsed.map((a: any) => ({ ...a, texto: toUpperClean(a?.texto) })));
          }
          return JSON.stringify([]);
        } catch {
          return JSON.stringify([]);
        }
      }
      return JSON.stringify(fallbackArr.map((a: any) => ({ ...a, texto: toUpperClean(a?.texto) })));
    };

    const parseSafeRastraJson = (rawJson: unknown, fallbackObj: any): string | null => {
      if (typeof rawJson === 'string') {
        try {
          const parsed = JSON.parse(rawJson);
          return parsed && typeof parsed === 'object' ? JSON.stringify(parsed) : null;
        } catch {
          return null;
        }
      }
      return fallbackObj ? JSON.stringify(fallbackObj) : null;
    };

    // 4. Sementales (en lotes)
    if (Array.isArray(backupData.stallions)) {
      const rows = backupData.stallions
        .filter((s: any) => s && s.id)
        .map((s: any) => {
          const campanaVal = s.campana || '2025-2026';
          const propName = toUpperClean(s.propietario);
          const notesArr = Array.isArray(s.anotaciones) ? s.anotaciones : [];
          return {
            id: s.id,
            tipo: s.tipo,
            campana: campanaVal,
            plaza_numero: toUpperClean(s.plazaNumero ?? s.plaza_numero),
            nombre: toUpperClean(s.nombre),
            identificacion_chip: toUpperClean(s.identificacionChip ?? s.identificacion_chip),
            ueln: toUpperClean(s.ueln),
            propietario: propName,
            owner_id: s.ownerId || s.owner_id || ownerIdLookup.get(`${campanaVal}\0${propName}`) || null,
            fecha_nacimiento: toUpperClean(s.fechaNacimiento ?? s.fecha_nacimiento),
            capa: normalizeCapa(s.capa),
            estado_aprobacion: s.estadoAprobacion || s.estado_aprobacion || 'AUTORIZADO',
            estado_presencia: (s.estadoPresencia || s.estado_presencia) === 'FUERA' ? 'FUERA' : 'DENTRO',
            fecha_entrada_marisma: toUpperNullable(s.fechaEntradaMarisma ?? s.fecha_entrada_marisma),
            fecha_salida_marisma: toUpperNullable(s.fechaSalidaMarisma ?? s.fecha_salida_marisma),
            numero_yeguas_cubiertas: s.numeroYeguasCubiertas ?? s.numero_yeguas_cubiertas ?? 0,
            zona_marisma: toUpperClean(s.zonaMarisma ?? s.zona_marisma),
            observaciones: toUpperClean(s.observaciones),
            documentos_json: parseSafeDocsJson(s.documentos_json, s.documentos || []),
            anotaciones_json: parseSafeNotesJson(s.anotaciones_json, notesArr),
            saneamiento1: s.tipo === 'BOVINO' && (s.saneamiento1 ? 1 : 0) ? 1 : 0,
            saneamiento2: s.tipo === 'BOVINO' && (s.saneamiento2 ? 1 : 0) ? 1 : 0,
          };
        });
      await upsertInBatches('stallions', rows, { onConflict: 'id' });
      counts.stallions = rows.length;
    }

    // 5. Animales (en lotes, evitando colisiones temporales con uq_animals_campana_plaza)
    if (Array.isArray(backupData.animals)) {
      const validAnimals = backupData.animals.filter((an: any) => an && an.id && an.plazaNumero !== undefined);
      const rows = validAnimals.map((an: any) => {
        const campanaVal = an.campana || '2025-2026';
        const propName = toUpperClean(an.propietario);
        const normalizedRastra = an.rastra
          ? {
              ...an.rastra,
              propietarioRastra: toUpperClean(an.rastra.propietarioRastra),
              rastrasChip: toUpperClean(an.rastra.rastrasChip),
              ueln: toUpperClean(an.rastra.ueln),
              nombre: toUpperClean(an.rastra.nombre),
              fechaNacimiento: toUpperClean(an.rastra.fechaNacimiento),
              capa: normalizeCapa(an.rastra.capa),
              fechaEntrada: an.rastra.fechaEntrada ? toUpperClean(an.rastra.fechaEntrada) : undefined,
              fechaSalida: an.rastra.fechaSalida ? toUpperClean(an.rastra.fechaSalida) : undefined,
              observaciones: an.rastra.observaciones ? toUpperClean(an.rastra.observaciones) : undefined,
            }
          : null;
        const notesArr = Array.isArray(an.anotaciones) ? an.anotaciones : [];

        return {
          id: an.id,
          tipo: an.tipo,
          campana: campanaVal,
          plaza_numero: toUpperClean(an.plazaNumero ?? an.plaza_numero),
          propietario: propName,
          owner_id: an.ownerId || an.owner_id || ownerIdLookup.get(`${campanaVal}\0${propName}`) || null,
          finca: toUpperClean(an.finca) || 'HINOJOS',
          identificacion1: toUpperClean(an.identificacion1),
          identificacion2: toUpperClean(an.identificacion2),
          nombre_animal: an.tipo === 'BOVINO' ? '' : toUpperClean(an.nombreAnimal ?? an.nombre_animal),
          sexo: an.sexo,
          fecha_nacimiento: toUpperClean(an.fechaNacimiento ?? an.fecha_nacimiento),
          capa: normalizeCapa(an.capa),
          fecha_ultima_revision: toUpperNullable(an.fechaUltimaRevision ?? an.fecha_ultima_revision),
          estado_presencia: an.estadoPresencia || an.estado_presencia || 'DENTRO',
          fecha_entrada_marisma: toUpperNullable(an.fechaEntradaMarisma ?? an.fecha_entrada_marisma),
          fecha_salida_marisma: toUpperNullable(an.fechaSalidaMarisma ?? an.fecha_salida_marisma),
          es_semental: an.esSemental || an.es_semental ? 1 : 0,
          es_plaza_vacante: an.esPlazaVacante || an.es_plaza_vacante ? 1 : 0,
          animal_anterior_id: an.animalAnteriorId || an.animal_anterior_id || null,
          rastra_json: parseSafeRastraJson(an.rastra_json, normalizedRastra),
          documentos_json: parseSafeDocsJson(an.documentos_json, an.documentos || []),
          anotaciones_json: parseSafeNotesJson(an.anotaciones_json, notesArr),
          saneamiento1:
            an.tipo === 'BOVINO' && !(an.esPlazaVacante || an.es_plaza_vacante) && (an.saneamiento1 ? 1 : 0) ? 1 : 0,
          saneamiento2:
            an.tipo === 'BOVINO' && !(an.esPlazaVacante || an.es_plaza_vacante) && (an.saneamiento2 ? 1 : 0) ? 1 : 0,
          creado_en: an.creadoEn || an.creado_en || nowIso,
          actualizado_en: nowIso,
        };
      });

      // Para evitar conflictos transitorios de plaza cuando un animal permutó tras el backup
      const idsToRestore = rows.map((r: any) => r.id);
      for (let i = 0; i < idsToRestore.length; i += 100) {
        const sliceIds = idsToRestore.slice(i, i + 100);
        const existingSlice = await fetchAllPages<any>((from, to) =>
          supabase.from('animals').select('id').in('id', sliceIds).order('id', { ascending: true }).range(from, to)
        );
        if (existingSlice.length > 0) {
          await Promise.all(
            existingSlice.map((e: any) =>
              supabase
                .from('animals')
                .update({ plaza_numero: `__TMP_RESTORE__${e.id}`, actualizado_en: nowIso })
                .eq('id', e.id)
            )
          );
        }
      }

      await upsertInBatches('animals', rows, { onConflict: 'id' });
      counts.animals = rows.length;
    }

    // 6. Movimientos (en lotes)
    if (Array.isArray(backupData.movements)) {
      const rows = backupData.movements
        .filter((m: any) => m && m.id && (m.animalId || m.animal_id))
        .map((m: any) => {
          const plazaNum = m.plazaNumero ?? m.plaza_numero ?? '';
          const tipoAnimal = m.tipoAnimal ?? m.tipo_animal;
          const isStallion = /^SEM/i.test(String(plazaNum).trim());
          return {
            id: m.id,
            animal_id: m.animalId ?? m.animal_id,
            campana: m.campana || '',
            identificacion1: toUpperClean(m.identificacion1),
            tipo_animal: tipoAnimal,
            plaza_numero: toUpperClean(plazaNum),
            nombre_animal:
              tipoAnimal === 'BOVINO' && !isStallion ? '' : toUpperClean(m.nombreAnimal ?? m.nombre_animal),
            propietario: toUpperClean(m.propietario),
            tipo_movimiento: m.tipoMovimiento ?? m.tipo_movimiento,
            fecha: toUpperClean(m.fecha),
            motivo: m.motivo,
            numero_guia: toUpperClean(m.numeroGuia ?? m.numero_guia),
            guarda_responsable: toUpperClean(m.guardaResponsable ?? m.guarda_responsable),
            observaciones: toUpperClean(m.observaciones),
            liberar_plaza: m.liberarPlaza || m.liberar_plaza ? 1 : 0,
          };
        });
      await upsertInBatches('movements', rows, { onConflict: 'id' });
      counts.movements = rows.length;
    }

    // 7. Entradas a Doñana (lista blanca explícita de columnas por tabla)
    if (Array.isArray(backupData.entradas_remesas)) {
      const rows = backupData.entradas_remesas
        .filter((r: any) => r && r.id)
        .map((r: any) => ({
          id: String(r.id),
          campana: String(r.campana || '2025-2026'),
          tipo_remesa: String(r.tipo_remesa || 'ORDINARIA'),
          titulo_oficial: String(r.titulo_oficial || ''),
          fechas_json: typeof r.fechas_json === 'string' ? r.fechas_json : '[]',
          dias_texto: String(r.dias_texto || ''),
          estado: String(r.estado || 'BORRADOR'),
          archivo_ods_nombre: r.archivo_ods_nombre ?? null,
          archivo_ods_url:
            typeof r.archivo_ods_url === 'string' && isSafeDocumentUrl(r.archivo_ods_url)
              ? r.archivo_ods_url.split('?')[0].trim()
              : null,
          fecha_envio_email: r.fecha_envio_email ?? null,
          destinatarios_email: r.destinatarios_email ?? null,
          observaciones_generales: r.observaciones_generales ?? null,
          creado_por_usuario_id: r.creado_por_usuario_id ?? null,
          creado_por_nombre: r.creado_por_nombre ?? null,
          creado_en: String(r.creado_en || nowIso),
          actualizado_en: String(r.actualizado_en || nowIso),
        }));
      await upsertInBatches('entradas_remesas', rows, { onConflict: 'id' });
      counts.entradas_remesas = rows.length;
    }
    if (Array.isArray(backupData.entradas_personas)) {
      const rows = backupData.entradas_personas
        .filter((p: any) => p && p.id && p.remesa_id)
        .map((p: any) => ({
          id: String(p.id),
          remesa_id: String(p.remesa_id),
          dia_semana: String(p.dia_semana || ''),
          fecha: String(p.fecha || ''),
          es_titular: p.es_titular ? 1 : 0,
          titular_id: p.titular_id ?? null,
          dni: p.dni ?? null,
          nombre_apellidos: String(p.nombre_apellidos || ''),
          owner_id: p.owner_id ?? null,
          faena: String(p.faena || ''),
          finca: String(p.finca || 'MARISMA DE HINOJOS'),
          matriculas: p.matriculas ?? null,
          telefono: p.telefono ?? null,
          observaciones_raw: p.observaciones_raw ?? null,
          orden_fila: Number.isFinite(Number(p.orden_fila)) ? Number(p.orden_fila) : 0,
        }));
      await upsertInBatches('entradas_personas', rows, { onConflict: 'id' });
      counts.entradas_personas = rows.length;
    }
    if (Array.isArray(backupData.entradas_animales)) {
      const rows = backupData.entradas_animales
        .filter((a: any) => a && a.id && a.remesa_id && a.persona_entrada_id)
        .map((a: any) => ({
          id: String(a.id),
          remesa_id: String(a.remesa_id),
          persona_entrada_id: String(a.persona_entrada_id),
          animal_id: a.animal_id ?? null,
          es_manual: a.es_manual ? 1 : 0,
          plaza_numero: String(a.plaza_numero || ''),
          identificacion_chip: String(a.identificacion_chip || ''),
          nombre_animal: a.nombre_animal ?? null,
          propietario_nombre: a.propietario_nombre ?? null,
          faena: String(a.faena || ''),
          guia_documento_id: a.guia_documento_id ?? null,
          guia_archivo_url:
            typeof a.guia_archivo_url === 'string' && isSafeDocumentUrl(a.guia_archivo_url)
              ? a.guia_archivo_url.split('?')[0].trim()
              : null,
          guia_archivo_nombre: a.guia_archivo_nombre ?? null,
          creado_en: String(a.creado_en || nowIso),
        }));
      await upsertInBatches('entradas_animales', rows, { onConflict: 'id' });
      counts.entradas_animales = rows.length;
    }

    // 8. PIGGAN (lista blanca explícita de columnas por tabla)
    if (Array.isArray(backupData.piggan_imports)) {
      const rows = backupData.piggan_imports
        .filter((p: any) => p && (p.especie === 'EQUINO' || p.especie === 'BOVINO'))
        .map((p: any) => ({
          especie: p.especie,
          archivo_nombre: String(p.archivo_nombre || ''),
          fecha_importacion: String(p.fecha_importacion || nowIso),
          fecha_documento: p.fecha_documento ?? null,
          explotacion_codigo: p.explotacion_codigo ?? null,
          total_registros: Number.isFinite(Number(p.total_registros)) ? Number(p.total_registros) : 0,
          total_paginas: Number.isFinite(Number(p.total_paginas)) ? Number(p.total_paginas) : 0,
          proveedor_ia: p.proveedor_ia ?? null,
          modelo_ia: p.modelo_ia ?? null,
          usuario_nombre: p.usuario_nombre ?? null,
          resumen_json: typeof p.resumen_json === 'string' ? p.resumen_json : null,
          actualizado_en: String(p.actualizado_en || nowIso),
        }));
      await upsertInBatches('piggan_imports', rows, { onConflict: 'especie' });
      counts.piggan_imports = rows.length;
    }
    if (Array.isArray(backupData.piggan_animals)) {
      const rows = backupData.piggan_animals
        .filter((a: any) => a && a.id && (a.especie === 'EQUINO' || a.especie === 'BOVINO'))
        .map((a: any) => ({
          id: String(a.id),
          especie: a.especie,
          numero_fila: Number.isFinite(Number(a.numero_fila)) ? Number(a.numero_fila) : 0,
          pagina_pdf: Number.isFinite(Number(a.pagina_pdf)) ? Number(a.pagina_pdf) : 1,
          identificador_principal: String(a.identificador_principal || ''),
          identificador_secundario: String(a.identificador_secundario || ''),
          nombre: String(a.nombre || ''),
          especie_texto: a.especie_texto ?? null,
          morfotipo: a.morfotipo ?? null,
          sexo: a.sexo ?? null,
          fecha_nacimiento: a.fecha_nacimiento ?? null,
          capa: a.capa ?? null,
          estado_actual: a.estado_actual ?? null,
          origen: a.origen ?? null,
          explotacion_nacimiento: a.explotacion_nacimiento ?? null,
          fecha_entrada_explotacion: a.fecha_entrada_explotacion ?? null,
          fecha_identificacion: a.fecha_identificacion ?? null,
          madre: a.madre ?? null,
          propietario_dni_cif: String(a.propietario_dni_cif || ''),
          propietario_nombre: String(a.propietario_nombre || ''),
          vacunado_lengua_azul: a.vacunado_lengua_azul ? 1 : 0,
          fecha_vacunacion_lengua_azul: a.fecha_vacunacion_lengua_azul ?? null,
          baja_animal: a.baja_animal ?? null,
          paises_engorde: a.paises_engorde ?? null,
          fecha_expedicion_dib: a.fecha_expedicion_dib ?? null,
          alertas_json: typeof a.alertas_json === 'string' ? a.alertas_json : null,
          extra_json: typeof a.extra_json === 'string' ? a.extra_json : null,
        }));
      await upsertInBatches('piggan_animals', rows, { onConflict: 'id' });
      counts.piggan_animals = rows.length;
    }

    // 9. Configuración (excluir secretos y destinos externos sensibles para impedir exfiltración vía backup)
    const BLOCKED_RESTORE_SETTINGS = new Set([
      'entradas_smtp_pass',
      'entradas_smtp_host',
      'entradas_smtp_port',
      'entradas_smtp_secure',
      'entradas_smtp_user',
      'entradas_email_destinatarios',
      'entradas_email_bcc',
      'piggan_ai_api_key',
      'piggan_ai_base_url',
      'piggan_ai_provider',
    ]);
    if (backupData.settings && typeof backupData.settings === 'object') {
      const settingsRows: Array<{ key: string; value: string }> = [];
      for (const [key, val] of Object.entries(backupData.settings)) {
        if (typeof val !== 'string') continue;
        if (BLOCKED_RESTORE_SETTINGS.has(key)) continue;
        if (key === 'entradas_smtp_host' && val.trim() && !isSafeSmtpHost(val.trim())) continue;
        if (key === 'piggan_ai_base_url' && val.trim() && !isSafeAiBaseUrl(val.trim())) continue;
        settingsRows.push({ key, value: val });
      }
      await upsertInBatches('settings', settingsRows, { onConflict: 'key' });
      counts.settings = settingsRows.length;
    }

    return { restoredCounts: counts };
  },

  // ============================================================================
};
