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

export const campaignsAndBackupRepo = {
  async createCampaignWithMigration(params: {
    nombre: string;
    cloneFromCampaign?: string;
    selectedOwners?: Owner[];
    selectedAnimals?: any[];
    setActiveImmediately?: boolean;
  }) {
    const { nombre, cloneFromCampaign, selectedOwners, selectedAnimals, setActiveImmediately } = params;
    const nowIso = new Date().toISOString();

    // 1. Preparar propietarios / ganaderos (respetando array vacío explícito)
    let ownersToInsert: any[] = [];
    const ownerIdByUpperName = new Map<string, string>();
    const mapOwnerForInsert = (ow: Owner) => {
      const id = `own-${Date.now()}-${Math.round(Math.random() * 1000000)}`;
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

    // 2. Preparar animales y sementales (respetando array vacío explícito)
    let animalsToProcess: any[] = [];
    if (Array.isArray(selectedAnimals)) {
      animalsToProcess = selectedAnimals;
    } else if (cloneFromCampaign) {
      animalsToProcess = await animalsRepo.getAnimals(cloneFromCampaign);
    }

    const animalsToInsert: any[] = [];
    const stallionsToInsert: any[] = [];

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
        const newId = `anm-${Date.now()}-${Math.round(Math.random() * 10000000)}`;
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

        if (an.esSemental) {
          stallionsToInsert.push({
            id: `stl-${Date.now()}-${Math.round(Math.random() * 1000000)}`,
            campana: nombre,
            tipo: an.tipo,
            nombre: an.nombreAnimal || 'SEMENTAL',
            plaza_numero: targetPlaza,
            identificacion_chip: an.identificacion1 || '',
            ueln: an.identificacion2 || '',
            propietario: an.propietario,
            owner_id: linkedOwnerId,
            fecha_nacimiento: an.fechaNacimiento || '',
            capa: an.capa || '',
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

    // 3. Ejecutar creación + traspaso en una sola transacción SQL (todo o nada)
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

  // 3. BOOTSTRAP UNIFICADO (B9: soporta carga solo de la campaña activa o todas, con paginación A1)
  async getBootstrap(
    isAdmin: boolean,
    options: { campana?: string; scope?: 'active' | 'all' } = {}
  ) {
    const [campaigns, activeCampVal, associations, users] = await Promise.all([
      settingsRepo.getCampaigns(),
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
      const rows = backupData.campaigns
        .map((c: any) => {
          const nombre = typeof c === 'string' ? c : c?.nombre;
          return nombre ? { nombre, activa: 0, creado_en: c?.creado_en || nowIso } : null;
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
            documentos_json:
              typeof s.documentos_json === 'string'
                ? s.documentos_json
                : JSON.stringify(s.documentos || []),
            anotaciones_json:
              typeof s.anotaciones_json === 'string'
                ? s.anotaciones_json
                : JSON.stringify(notesArr.map((a: any) => ({ ...a, texto: toUpperClean(a.texto) }))),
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
        const normalizedNotes = (an.anotaciones || []).map((a: any) => ({ ...a, texto: toUpperClean(a.texto) }));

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
          rastra_json:
            typeof an.rastra_json === 'string'
              ? an.rastra_json
              : normalizedRastra
              ? JSON.stringify(normalizedRastra)
              : null,
          documentos_json:
            typeof an.documentos_json === 'string'
              ? an.documentos_json
              : JSON.stringify(an.documentos || []),
          anotaciones_json:
            typeof an.anotaciones_json === 'string'
              ? an.anotaciones_json
              : JSON.stringify(normalizedNotes),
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

    // 7. Entradas a Doñana (remesas -> personas -> animales en lotes)
    if (Array.isArray(backupData.entradas_remesas)) {
      const rows = backupData.entradas_remesas.filter((r: any) => r && r.id);
      await upsertInBatches('entradas_remesas', rows, { onConflict: 'id' });
      counts.entradas_remesas = rows.length;
    }
    if (Array.isArray(backupData.entradas_personas)) {
      const rows = backupData.entradas_personas.filter((p: any) => p && p.id && p.remesa_id);
      await upsertInBatches('entradas_personas', rows, { onConflict: 'id' });
      counts.entradas_personas = rows.length;
    }
    if (Array.isArray(backupData.entradas_animales)) {
      const rows = backupData.entradas_animales.filter((a: any) => a && a.id && a.remesa_id && a.persona_entrada_id);
      await upsertInBatches('entradas_animales', rows, { onConflict: 'id' });
      counts.entradas_animales = rows.length;
    }

    // 8. PIGGAN (imports -> animals en lotes)
    if (Array.isArray(backupData.piggan_imports)) {
      const rows = backupData.piggan_imports.filter((p: any) => p && p.especie);
      await upsertInBatches('piggan_imports', rows, { onConflict: 'especie' });
      counts.piggan_imports = rows.length;
    }
    if (Array.isArray(backupData.piggan_animals)) {
      const rows = backupData.piggan_animals.filter((a: any) => a && a.id && a.especie);
      await upsertInBatches('piggan_animals', rows, { onConflict: 'id' });
      counts.piggan_animals = rows.length;
    }

    // 9. Configuración (preservando credenciales sensibles existentes y validando destinos externos)
    if (backupData.settings && typeof backupData.settings === 'object') {
      const settingsRows: Array<{ key: string; value: string }> = [];
      for (const [key, val] of Object.entries(backupData.settings)) {
        if (typeof val !== 'string') continue;
        if (key === 'entradas_smtp_pass' || key === 'piggan_ai_api_key') continue;
        if (key === 'entradas_smtp_host' && val.trim() && !isSafeSmtpHost(val.trim())) {
          console.warn('[SEGURIDAD] entradas_smtp_host en backup ZIP omitido por no ser un host externo válido.');
          continue;
        }
        if (key === 'piggan_ai_base_url' && val.trim() && !isSafeAiBaseUrl(val.trim())) {
          console.warn('[SEGURIDAD] piggan_ai_base_url en backup ZIP omitido por no ser una URL válida.');
          continue;
        }
        settingsRows.push({ key, value: val });
      }
      await upsertInBatches('settings', settingsRows, { onConflict: 'key' });
      counts.settings = settingsRows.length;
    }

    return { restoredCounts: counts };
  },

  // ============================================================================
};
