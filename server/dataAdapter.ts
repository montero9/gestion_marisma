import fs from 'node:fs';
import path from 'node:path';
import { supabase } from './supabaseClient.js';
import {
  uploadToR2,
  downloadFromR2,
  downloadRangeFromR2,
  headR2Object,
  deleteFromR2,
  deleteManyFromR2,
  listR2Objects,
  getPresignedUploadUrl as createR2PresignedUploadUrl,
  getPresignedDownloadUrl as createR2PresignedDownloadUrl,
} from './r2Client.js';
import {
  Animal,
  Owner,
  Stallion,
  Movement,
  User,
  Association,
  AuditLog,
  EntradaRemesa,
  EstadoRemesa,
  EntradaPersona,
  EntradaAnimal,
  AnimalType,
  PigganImportMeta,
  PigganAnimalRecord,
} from '../src/types/marisma.js';
import {
  mapAnimalRow,
  mapOwnerRow,
  mapStallionRow,
  mapMovementRow,
  mapUserRow,
  mapAuditLogRow,
  mapEntradaRemesaRow,
  mapEntradaPersonaRow,
  mapEntradaAnimalRow,
} from './mappers.js';
import { isSafeSmtpHost, isSafeAiBaseUrl } from './services/networkSafety.js';

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function toUpperClean(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().toUpperCase();
}

function toUpperNullable(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().toUpperCase();
  return cleaned ? cleaned : null;
}

function normalizeCapa(value: unknown): string {
  const upper = toUpperClean(value);
  return upper === 'CASTAÑA' ? 'CASTAÑO' : upper;
}

function extractStorageFilename(url?: string | null): string {
  if (!url || typeof url !== 'string') return '';
  return path.basename(url.split('?')[0].trim());
}

export const dataAdapter = {
  // 1. USUARIOS
  async getUsers(): Promise<User[]> {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .order('nombre_completo', { ascending: true });
    if (error) throw error;
    return (data || []).map(mapUserRow);
  },

  async getUserById(id: string): Promise<any | null> {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data || null;
  },

  async getUserByUsername(username: string): Promise<any | null> {
    const clean = username.trim().toLowerCase();
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('username', clean)
      .maybeSingle();
    if (error) throw error;
    return data || null;
  },

  async saveUser(user: {
    id: string;
    username: string;
    nombreCompleto: string;
    rol: string;
    cargo?: string;
    email?: string;
    avatarInitials?: string;
    activo: number | boolean;
    passwordHash?: string;
    campanaActiva?: string;
    tokenVersion?: number;
  }) {
    const row: any = {
      id: user.id,
      username: user.username,
      nombre_completo: user.nombreCompleto,
      rol: user.rol,
      cargo: user.cargo || '',
      email: user.email || '',
      avatar_initials: user.avatarInitials || '',
      activo: user.activo ? 1 : 0,
      campana_activa: user.campanaActiva || '2025-2026',
    };
    if (user.passwordHash) {
      row.password_hash = user.passwordHash;
    }
    if (typeof user.tokenVersion === 'number') {
      row.token_version = user.tokenVersion;
    }
    const { data, error } = await supabase.from('users').upsert(row).select().single();
    if (error) throw error;
    return mapUserRow(data);
  },

  async bumpUserTokenVersion(userId: string): Promise<number> {
    const existing = await this.getUserById(userId);
    const nextVersion = Number(existing?.token_version ?? 1) + 1;
    const { error } = await supabase
      .from('users')
      .update({ token_version: nextVersion })
      .eq('id', userId);
    if (error) throw error;
    return nextVersion;
  },

  async getLoginBlockRemainingSeconds(keys: string[]): Promise<number> {
    const cleanKeys = Array.from(new Set(keys.filter(Boolean)));
    if (cleanKeys.length === 0) return 0;

    const { data, error } = await supabase
      .from('login_attempts')
      .select('attempt_key, blocked_until')
      .in('attempt_key', cleanKeys);
    if (error) {
      console.warn('[LoginLimit] Error consultando login_attempts:', error.message);
      return 0;
    }

    const now = Date.now();
    let maxRemainingSec = 0;
    for (const row of data || []) {
      if (row.blocked_until) {
        const blockedMs = new Date(row.blocked_until).getTime();
        if (blockedMs > now) {
          const remaining = Math.ceil((blockedMs - now) / 1000);
          if (remaining > maxRemainingSec) maxRemainingSec = remaining;
        }
      }
    }
    return maxRemainingSec;
  },

  async recordFailedLoginAttempt(
    keys: string[],
    maxFailedAttempts = 5,
    windowMs = 15 * 60 * 1000,
    blockDurationMs = 5 * 60 * 1000
  ): Promise<void> {
    const cleanKeys = Array.from(new Set(keys.filter(Boolean)));
    if (cleanKeys.length === 0) return;

    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    for (const attemptKey of cleanKeys) {
      try {
        const { data: existing } = await supabase
          .from('login_attempts')
          .select('failed_count, window_start')
          .eq('attempt_key', attemptKey)
          .maybeSingle();

        const windowStartMs = existing?.window_start ? new Date(existing.window_start).getTime() : 0;
        const isExpiredWindow = !existing || now - windowStartMs > windowMs;
        const nextCount = isExpiredWindow ? 1 : Number(existing.failed_count || 0) + 1;
        const nextWindowStart = isExpiredWindow ? nowIso : existing.window_start;
        const blockedUntil =
          nextCount >= maxFailedAttempts ? new Date(now + blockDurationMs).toISOString() : null;

        await supabase.from('login_attempts').upsert({
          attempt_key: attemptKey,
          failed_count: nextCount,
          window_start: nextWindowStart,
          blocked_until: blockedUntil,
          updated_at: nowIso,
        });
      } catch (err: any) {
        console.warn('[LoginLimit] Error registrando intento fallido:', err?.message);
      }
    }
  },

  async clearLoginAttempts(keys: string[]): Promise<void> {
    const cleanKeys = Array.from(new Set(keys.filter(Boolean)));
    if (cleanKeys.length > 0) {
      try {
        await supabase.from('login_attempts').delete().in('attempt_key', cleanKeys);
      } catch (err: any) {
        console.warn('[LoginLimit] Error limpiando intentos:', err?.message);
      }
    }

    // Limpieza oportunista de registros caducados (>24h)
    try {
      const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      await supabase.from('login_attempts').delete().lt('updated_at', cutoffIso);
    } catch {}
  },

  async deleteUser(id: string) {
    const { error } = await supabase.from('users').delete().eq('id', id);
    if (error) throw error;
    return true;
  },

  // 2. CONFIGURACIÓN Y CAMPAÑAS
  async getSettings(): Promise<Record<string, string>> {
    const { data, error } = await supabase.from('settings').select('*');
    if (error) throw error;
    const res: Record<string, string> = {};
    (data || []).forEach((row: any) => {
      res[row.key] = row.value;
    });
    return res;
  },

  async getSetting(key: string): Promise<string | null> {
    const { data, error } = await supabase
      .from('settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();
    if (error) throw error;
    return data ? data.value : null;
  },

  async setSetting(key: string, value: string) {
    const { error } = await supabase.from('settings').upsert({ key, value });
    if (error) throw error;
  },

  async getCampaigns(): Promise<string[]> {
    const { data, error } = await supabase
      .from('campaigns')
      .select('nombre')
      .order('creado_en', { ascending: false });
    if (error) throw error;
    return (data || []).map((r: any) => r.nombre);
  },

  async saveCampaign(nombre: string, activa = 0) {
    const { error } = await supabase.from('campaigns').upsert({
      nombre,
      activa,
      creado_en: new Date().toISOString(),
    });
    if (error) throw error;
  },

  async createCampaignWithMigration(params: {
    nombre: string;
    cloneFromCampaign?: string;
    selectedOwners?: Owner[];
    selectedAnimals?: any[];
    setActiveImmediately?: boolean;
  }) {
    const { nombre, cloneFromCampaign, selectedOwners, selectedAnimals, setActiveImmediately } = params;

    // 1. Guardar la campaña en la tabla campaigns
    await this.saveCampaign(nombre, setActiveImmediately !== false ? 1 : 0);

    // 2. Traspasar propietarios / ganaderos
    // Si se recibe un array explícito (aunque esté vacío []), se respeta tal cual
    // para permitir crear campañas limpias sin hacer fallback al clonado completo.
    let ownersToInsert: any[] = [];
    if (Array.isArray(selectedOwners)) {
      ownersToInsert = selectedOwners.map((ow) => ({
        id: `own-${Date.now()}-${Math.round(Math.random() * 1000000)}`,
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
      }));
    } else if (cloneFromCampaign) {
      const sourceOwners = await this.getOwners(cloneFromCampaign);
      ownersToInsert = sourceOwners.map((ow) => ({
        id: `own-${Date.now()}-${Math.round(Math.random() * 1000000)}`,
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
      }));
    }

    if (ownersToInsert.length > 0) {
      for (let i = 0; i < ownersToInsert.length; i += 50) {
        const batch = ownersToInsert.slice(i, i + 50);
        const { error } = await supabase.from('owners').insert(batch);
        if (error) throw error;
      }
    }

    // 3. Traspasar animales
    // Si se recibe un array explícito (aunque esté vacío []), se respeta tal cual.
    let animalsToProcess: any[] = [];
    if (Array.isArray(selectedAnimals)) {
      animalsToProcess = selectedAnimals;
    } else if (cloneFromCampaign) {
      animalsToProcess = await this.getAnimals(cloneFromCampaign);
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
          creado_en: new Date().toISOString(),
          actualizado_en: new Date().toISOString(),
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
            fecha_nacimiento: an.fechaNacimiento || '',
            capa: an.capa || '',
            estado_aprobacion: 'AUTORIZADO',
            numero_yeguas_cubiertas: 0,
            zona_marisma: '',
            observaciones: 'RENOVACIÓN CAMPAÑA',
          });
        }
      }

      if (animalsToInsert.length > 0) {
        for (let i = 0; i < animalsToInsert.length; i += 50) {
          const batch = animalsToInsert.slice(i, i + 50);
          const { error } = await supabase.from('animals').insert(batch);
          if (error) throw error;
        }
      }

      if (stallionsToInsert.length > 0) {
        for (let i = 0; i < stallionsToInsert.length; i += 50) {
          const batch = stallionsToInsert.slice(i, i + 50);
          const { error } = await supabase.from('stallions').insert(batch);
          if (error) throw error;
        }
      }
    }

    // 4. Activar inmediatamente si procede
    if (setActiveImmediately !== false) {
      await this.setSetting('active_campaign', nombre);
    }

    return {
      success: true,
      activeCampaign: nombre,
      ownersCount: ownersToInsert.length,
      animalsCount: animalsToInsert.length,
    };
  },

  async deleteCampaign(nombre: string) {
    const { error } = await supabase.from('campaigns').delete().eq('nombre', nombre);
    if (error) throw error;
  },

  // 3. BOOTSTRAP UNIFICADO
  async getBootstrap(isAdmin: boolean) {
    const [animalsRes, ownersRes, asocsRes, stallionsRes, movsRes, campaignsRes, activeCampSetting, usersRes] =
      await Promise.all([
        supabase.from('animals').select('*').order('plaza_numero', { ascending: true }),
        supabase.from('owners').select('*').order('nombre_completo', { ascending: true }),
        supabase.from('associations').select('*').order('nombre', { ascending: true }),
        supabase.from('stallions').select('*').order('nombre', { ascending: true }),
        supabase.from('movements').select('*').order('fecha', { ascending: false }),
        supabase.from('campaigns').select('nombre').order('creado_en', { ascending: false }),
        supabase.from('settings').select('value').eq('key', 'active_campaign').maybeSingle(),
        isAdmin
          ? supabase.from('users').select('*').order('nombre_completo', { ascending: true })
          : Promise.resolve({ data: [] as any[], error: null }),
      ]);

    if (animalsRes.error) throw animalsRes.error;
    if (ownersRes.error) throw ownersRes.error;
    if (asocsRes.error) throw asocsRes.error;
    if (stallionsRes.error) throw stallionsRes.error;
    if (movsRes.error) throw movsRes.error;
    if (campaignsRes.error) throw campaignsRes.error;

    const campaigns = (campaignsRes.data || []).map((r: any) => r.nombre);
    let activeCampaign = activeCampSetting?.data?.value || '';
    if (!activeCampaign || !campaigns.includes(activeCampaign)) {
      activeCampaign = campaigns[0] || '2025-2026';
      await this.setSetting('active_campaign', activeCampaign);
    }

    return {
      animals: (animalsRes.data || []).map(mapAnimalRow),
      owners: (ownersRes.data || []).map(mapOwnerRow),
      associations: (asocsRes.data || []).map((r: any) => ({
        id: r.id,
        nombre: r.nombre,
        cif: r.cif,
        creadoEn: r.creado_en,
      })),
      stallions: (stallionsRes.data || []).map(mapStallionRow),
      movements: (movsRes.data || []).map(mapMovementRow),
      campaigns,
      activeCampaign,
      users: (usersRes.data || []).map(mapUserRow),
    };
  },

  // 4. ANIMALES
  async getAnimals(campana?: string, tipo?: string): Promise<Animal[]> {
    let query = supabase.from('animals').select('*').order('plaza_numero', { ascending: true });
    if (campana) query = query.eq('campana', campana);
    if (tipo) query = query.eq('tipo', tipo);
    const { data, error } = await query;
    if (error) throw error;
    return (data || []).map(mapAnimalRow);
  },

  async getAnimalById(id: string): Promise<Animal | null> {
    const { data, error } = await supabase.from('animals').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data ? mapAnimalRow(data) : null;
  },

  async saveAnimal(animal: Animal): Promise<Animal> {
    const existing = await this.getAnimalById(animal.id);
    const previousDocFiles = new Set(
      (existing?.documentos || [])
        .map((d) => extractStorageFilename(d?.url))
        .filter(Boolean)
    );
    const nextDocFiles = new Set(
      (animal.documentos || [])
        .map((d) => extractStorageFilename(d?.url))
        .filter(Boolean)
    );

    const normalizedRastra = animal.rastra
      ? {
          ...animal.rastra,
          propietarioRastra: toUpperClean(animal.rastra.propietarioRastra),
          rastrasChip: toUpperClean(animal.rastra.rastrasChip),
          ueln: toUpperClean(animal.rastra.ueln),
          nombre: toUpperClean(animal.rastra.nombre),
          fechaNacimiento: toUpperClean(animal.rastra.fechaNacimiento),
          capa: normalizeCapa(animal.rastra.capa),
          fechaEntrada: animal.rastra.fechaEntrada ? toUpperClean(animal.rastra.fechaEntrada) : undefined,
          fechaSalida: animal.rastra.fechaSalida ? toUpperClean(animal.rastra.fechaSalida) : undefined,
          observaciones: animal.rastra.observaciones ? toUpperClean(animal.rastra.observaciones) : undefined,
        }
      : null;

    const normalizedAnotaciones = (animal.anotaciones || []).map((a) => ({
      ...a,
      texto: toUpperClean(a.texto),
    }));

    const row = {
      id: animal.id,
      tipo: animal.tipo,
      campana: animal.campana,
      plaza_numero: toUpperClean(animal.plazaNumero),
      propietario: toUpperClean(animal.propietario),
      finca: toUpperClean(animal.finca) || 'HINOJOS',
      identificacion1: toUpperClean(animal.identificacion1),
      identificacion2: toUpperClean(animal.identificacion2),
      nombre_animal: animal.tipo === 'BOVINO' ? '' : toUpperClean(animal.nombreAnimal),
      sexo: animal.sexo,
      fecha_nacimiento: toUpperClean(animal.fechaNacimiento),
      capa: normalizeCapa(animal.capa),
      fecha_ultima_revision: toUpperNullable(animal.fechaUltimaRevision),
      estado_presencia: animal.estadoPresencia,
      fecha_entrada_marisma: toUpperNullable(animal.fechaEntradaMarisma),
      fecha_salida_marisma: toUpperNullable(animal.fechaSalidaMarisma),
      es_semental: animal.esSemental ? 1 : 0,
      es_plaza_vacante: animal.esPlazaVacante ? 1 : 0,
      animal_anterior_id: animal.animalAnteriorId || null,
      rastra_json: normalizedRastra ? JSON.stringify(normalizedRastra) : null,
      documentos_json: JSON.stringify(animal.documentos || []),
      anotaciones_json: JSON.stringify(normalizedAnotaciones),
      creado_en: animal.creadoEn || new Date().toISOString(),
      actualizado_en: new Date().toISOString(),
    };

    const { data, error } = await supabase.from('animals').upsert(row).select().single();
    if (error) throw error;

    // Si se quitaron documentos desde la ficha, borrarlos de R2 solo cuando ya no queden referencias
    for (const prevFile of previousDocFiles) {
      if (!nextDocFiles.has(prevFile) && !prevFile.startsWith('guia_')) {
        await this.deleteDocumentIfUnreferenced(prevFile, { excludeAnimalId: animal.id });
      }
    }

    return mapAnimalRow(data);
  },

  async isDocumentFileReferenced(
    filename: string,
    options: { excludeAnimalId?: string; excludeStallionId?: string; excludeRemesaId?: string } = {}
  ): Promise<boolean> {
    const cleanFilename = extractStorageFilename(filename);
    if (!cleanFilename) return false;

    const escapedFilename = escapeLikePattern(cleanFilename);
    const [animalRes, stallionRes, entradaRes] = await Promise.all([
      supabase.from('animals').select('id').ilike('documentos_json', `%${escapedFilename}%`),
      supabase.from('stallions').select('id').ilike('documentos_json', `%${escapedFilename}%`),
      supabase.from('entradas_animales').select('remesa_id').ilike('guia_archivo_url', `%${escapedFilename}%`),
    ]);

    if ((animalRes.data || []).some((r: any) => r?.id && r.id !== options.excludeAnimalId)) {
      return true;
    }
    if ((stallionRes.data || []).some((r: any) => r?.id && r.id !== options.excludeStallionId)) {
      return true;
    }
    if ((entradaRes.data || []).some((r: any) => r?.remesa_id && r.remesa_id !== options.excludeRemesaId)) {
      return true;
    }
    return false;
  },

  async deleteDocumentIfUnreferenced(
    filenameOrUrl: string,
    options: { excludeAnimalId?: string; excludeStallionId?: string; excludeRemesaId?: string } = {}
  ): Promise<boolean> {
    const safeFilename = extractStorageFilename(filenameOrUrl);
    if (!safeFilename) return false;

    const stillReferenced = await this.isDocumentFileReferenced(safeFilename, options);
    if (stillReferenced) {
      return false;
    }

    try {
      await deleteFromR2(safeFilename);
    } catch (err: any) {
      console.warn(`[deleteDocumentIfUnreferenced] Aviso borrando R2 ${safeFilename}:`, err.message);
    }

    try {
      const localPath = path.resolve(process.cwd(), 'uploads', 'documents', safeFilename);
      if (fs.existsSync(localPath)) {
        fs.unlinkSync(localPath);
      }
    } catch {}

    return true;
  },

  async cleanupEntityDocuments(
    id: string,
    documentos?: Array<{ url?: string }>,
    entityType: 'ANIMAL' | 'STALLION' = 'ANIMAL'
  ): Promise<void> {
    try {
      const candidateFiles = new Set<string>();

      if (Array.isArray(documentos)) {
        for (const doc of documentos) {
          const clean = extractStorageFilename(doc?.url);
          if (clean) candidateFiles.add(clean);
        }
      }

      try {
        const matchedFiles = await listR2Objects(`${id}_`);
        for (const f of matchedFiles) {
          if (f.key) candidateFiles.add(f.key);
        }
      } catch (err: any) {
        console.warn(`Error listando archivos asociados a ${id}:`, err.message);
      }

      const filesToDelete: string[] = [];
      const refOpts = entityType === 'STALLION' ? { excludeStallionId: id } : { excludeAnimalId: id };
      for (const file of candidateFiles) {
        const usedElsewhere = await this.isDocumentFileReferenced(file, refOpts);
        if (!usedElsewhere) {
          filesToDelete.push(file);
        }
      }

      if (filesToDelete.length > 0) {
        await this.deleteDocuments(filesToDelete);
      }

      const localDocsDir = path.resolve(process.cwd(), 'uploads', 'documents');
      for (const filename of filesToDelete) {
        const localPath = path.join(localDocsDir, filename);
        if (fs.existsSync(localPath)) {
          try {
            fs.unlinkSync(localPath);
          } catch {}
        }
      }
    } catch (cleanErr: any) {
      console.warn(`Error limpiando archivos de ${id}:`, cleanErr.message);
    }
  },

  async deleteAnimal(id: string) {
    const animal = await this.getAnimalById(id);
    await this.cleanupEntityDocuments(id, animal?.documentos, 'ANIMAL');

    const { error } = await supabase.from('animals').delete().eq('id', id);
    if (error) throw error;
    return true;
  },

  async updateAnimalPlazasBatch(
    updates: Array<{ id: string; plazaNumero: string; anotaciones?: any[] }>
  ): Promise<void> {
    const nowIso = new Date().toISOString();
    const chunkSize = 10;
    for (let i = 0; i < updates.length; i += chunkSize) {
      const slice = updates.slice(i, i + chunkSize);
      await Promise.all(
        slice.map(async (item) => {
          const payload: Record<string, any> = {
            plaza_numero: toUpperClean(item.plazaNumero),
            actualizado_en: nowIso,
          };
          if (item.anotaciones !== undefined) {
            payload.anotaciones_json = JSON.stringify(
              item.anotaciones.map((a) => ({ ...a, texto: toUpperClean(a.texto) }))
            );
          }
          const { error } = await supabase.from('animals').update(payload).eq('id', item.id);
          if (error) throw error;
        })
      );
    }
  },

  // 5. PROPIETARIOS / GANADEROS
  async getOwners(campana?: string): Promise<Owner[]> {
    let query = supabase.from('owners').select('*').order('nombre_completo', { ascending: true });
    if (campana) query = query.eq('campana', campana);
    const { data, error } = await query;
    if (error) throw error;
    return (data || []).map(mapOwnerRow);
  },

  async syncOwnerReferences(params: {
    ownerId: string;
    campana: string;
    oldName: string;
    newName: string;
    newDni?: string;
    includeHistoricalEntradasAndMovements?: boolean;
  }): Promise<{ animalsUpdated: number; stallionsUpdated: number; movementsUpdated: number }> {
    const cleanOld = toUpperClean(params.oldName);
    const cleanNew = toUpperClean(params.newName);
    const cleanDni = params.newDni !== undefined ? toUpperClean(params.newDni) : undefined;
    const nowIso = new Date().toISOString();

    let animalsUpdated = 0;
    let stallionsUpdated = 0;
    let movementsUpdated = 0;

    if (cleanOld && cleanNew && cleanOld !== cleanNew) {
      // 1. Animales (propietario principal y propietarioRastra dentro de rastra_json)
      const { data: campAnimals, error: aniErr } = await supabase
        .from('animals')
        .select('id, propietario, rastra_json')
        .eq('campana', params.campana);
      if (aniErr) throw aniErr;

      const animalUpdates: Array<{ id: string; payload: Record<string, any> }> = [];
      for (const row of campAnimals || []) {
        const payload: Record<string, any> = {};
        let dirty = false;

        if (toUpperClean(row.propietario) === cleanOld) {
          payload.propietario = cleanNew;
          dirty = true;
        }

        if (row.rastra_json) {
          try {
            const parsed =
              typeof row.rastra_json === 'string' ? JSON.parse(row.rastra_json) : row.rastra_json;
            if (parsed && typeof parsed === 'object') {
              let rastraDirty = false;
              if (toUpperClean(parsed.propietarioRastra) === cleanOld) {
                parsed.propietarioRastra = cleanNew;
                rastraDirty = true;
              }
              if (toUpperClean(parsed.propietario) === cleanOld) {
                parsed.propietario = cleanNew;
                rastraDirty = true;
              }
              if (rastraDirty) {
                payload.rastra_json = JSON.stringify(parsed);
                dirty = true;
              }
            }
          } catch {}
        }

        if (dirty) {
          payload.actualizado_en = nowIso;
          animalUpdates.push({ id: row.id, payload });
        }
      }

      for (let i = 0; i < animalUpdates.length; i += 20) {
        const slice = animalUpdates.slice(i, i + 20);
        await Promise.all(
          slice.map(async (u) => {
            const { error } = await supabase.from('animals').update(u.payload).eq('id', u.id);
            if (error) throw error;
          })
        );
      }
      animalsUpdated = animalUpdates.length;

      // 2. Sementales de la campaña
      const { data: campStallions, error: stErr } = await supabase
        .from('stallions')
        .select('id, propietario')
        .eq('campana', params.campana);
      if (stErr) throw stErr;

      const stallionIdsToUpdate = (campStallions || [])
        .filter((s: any) => toUpperClean(s.propietario) === cleanOld)
        .map((s: any) => s.id);

      for (let i = 0; i < stallionIdsToUpdate.length; i += 50) {
        const slice = stallionIdsToUpdate.slice(i, i + 50);
        const { error } = await supabase
          .from('stallions')
          .update({ propietario: cleanNew })
          .in('id', slice);
        if (error) throw error;
      }
      stallionsUpdated = stallionIdsToUpdate.length;

      // 3. Movimientos y Entradas (cuando es edición/corrección del nombre del titular)
      if (params.includeHistoricalEntradasAndMovements) {
        const { data: campMovs, error: movErr } = await supabase
          .from('movements')
          .select('id, propietario')
          .eq('campana', params.campana);
        if (movErr) throw movErr;

        const movIds = (campMovs || [])
          .filter((m: any) => toUpperClean(m.propietario) === cleanOld)
          .map((m: any) => m.id);

        for (let i = 0; i < movIds.length; i += 50) {
          const slice = movIds.slice(i, i + 50);
          const { error } = await supabase
            .from('movements')
            .update({ propietario: cleanNew })
            .in('id', slice);
          if (error) throw error;
        }
        movementsUpdated = movIds.length;

        const { data: remRows, error: remErr } = await supabase
          .from('entradas_remesas')
          .select('id')
          .eq('campana', params.campana);
        if (remErr) throw remErr;

        const remIds = (remRows || []).map((r: any) => r.id).filter(Boolean);
        if (remIds.length > 0) {
          const { data: perRows, error: perErr } = await supabase
            .from('entradas_personas')
            .select('id, owner_id, titular_id, nombre_apellidos, dni')
            .in('remesa_id', remIds);
          if (perErr) throw perErr;

          for (const p of perRows || []) {
            const isLinkedById = p.owner_id === params.ownerId || p.titular_id === params.ownerId;
            const isLinkedByName = toUpperClean(p.nombre_apellidos) === cleanOld;
            if (!isLinkedById && !isLinkedByName) continue;

            const pUpdate: Record<string, any> = { nombre_apellidos: cleanNew };
            if (isLinkedById && cleanDni !== undefined) {
              pUpdate.dni = cleanDni || null;
            }
            await supabase.from('entradas_personas').update(pUpdate).eq('id', p.id);
          }

          const { data: entAniRows, error: entAniErr } = await supabase
            .from('entradas_animales')
            .select('id, propietario_nombre')
            .in('remesa_id', remIds);
          if (entAniErr) throw entAniErr;

          const entAniIds = (entAniRows || [])
            .filter((a: any) => toUpperClean(a.propietario_nombre) === cleanOld)
            .map((a: any) => a.id);

          for (let i = 0; i < entAniIds.length; i += 50) {
            const slice = entAniIds.slice(i, i + 50);
            await supabase
              .from('entradas_animales')
              .update({ propietario_nombre: cleanNew })
              .in('id', slice);
          }
        }
      }
    } else if (params.includeHistoricalEntradasAndMovements && cleanDni !== undefined) {
      // Aunque el nombre no cambie, si cambió el DNI/CIF sincronizar personas vinculadas en Entradas
      const { data: remRows } = await supabase
        .from('entradas_remesas')
        .select('id')
        .eq('campana', params.campana);
      const remIds = (remRows || []).map((r: any) => r.id).filter(Boolean);
      if (remIds.length > 0) {
        const { data: perRows } = await supabase
          .from('entradas_personas')
          .select('id, owner_id, titular_id')
          .in('remesa_id', remIds);
        for (const p of perRows || []) {
          if (p.owner_id === params.ownerId || p.titular_id === params.ownerId) {
            await supabase
              .from('entradas_personas')
              .update({ dni: cleanDni || null })
              .eq('id', p.id);
          }
        }
      }
    }

    return { animalsUpdated, stallionsUpdated, movementsUpdated };
  },

  async saveOwner(owner: Owner): Promise<Owner> {
    const campanaVal = owner.campana || '2025-2026';
    const normalizedDni = toUpperClean(owner.dniCif);
    const normalizedName = toUpperClean(owner.nombreCompleto);

    const { data: existingOwner } = await supabase
      .from('owners')
      .select('id, campana, nombre_completo, dni_cif')
      .eq('id', owner.id)
      .maybeSingle();

    if (normalizedDni) {
      const { data: existingRows, error: dupErr } = await supabase
        .from('owners')
        .select('id, nombre_completo')
        .eq('campana', campanaVal)
        .eq('dni_cif', normalizedDni)
        .neq('id', owner.id)
        .limit(1);
      if (dupErr) throw dupErr;
      if (existingRows && existingRows.length > 0) {
        const err: any = new Error(
          `Ya existe un propietario registrado en la campaña ${campanaVal} con el DNI/CIF ${normalizedDni} (${existingRows[0].nombre_completo}).`
        );
        err.statusCode = 409;
        throw err;
      }
    }

    const row = {
      id: owner.id,
      campana: campanaVal,
      nombre_completo: normalizedName,
      dni_cif: normalizedDni,
      telefono: toUpperClean(owner.telefono),
      email: (owner.email || '').trim(),
      direccion: toUpperClean(owner.direccion),
      municipio: toUpperClean(owner.municipio) || 'HINOJOS',
      codigo_rega: toUpperClean(owner.codigoRega),
      asociacion: toUpperClean(owner.asociacion),
      notas: toUpperClean(owner.notas),
    };
    const { data, error } = await supabase.from('owners').upsert(row).select().single();
    if (error) throw error;

    const prevName = toUpperClean(existingOwner?.nombre_completo);
    const prevDni = toUpperClean(existingOwner?.dni_cif);
    const effectiveCampana = existingOwner?.campana || campanaVal;

    if (existingOwner && (prevName !== normalizedName || prevDni !== normalizedDni)) {
      await this.syncOwnerReferences({
        ownerId: owner.id,
        campana: effectiveCampana,
        oldName: prevName,
        newName: normalizedName,
        newDni: normalizedDni,
        includeHistoricalEntradasAndMovements: true,
      });
    }

    return mapOwnerRow(data);
  },

  async deleteOwner(
    id: string,
    reassignAnimalesTo?: string
  ): Promise<{ deletedOwner: Owner; reassignedCount: number }> {
    const { data: existing, error: fetchErr } = await supabase
      .from('owners')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!existing) {
      const err: any = new Error('Propietario no encontrado');
      err.statusCode = 404;
      throw err;
    }

    const campanaVal = existing.campana || '2025-2026';
    const ownerName = toUpperClean(existing.nombre_completo);

    const [aniRes, stRes] = await Promise.all([
      supabase.from('animals').select('id, propietario').eq('campana', campanaVal),
      supabase.from('stallions').select('id, propietario').eq('campana', campanaVal),
    ]);
    if (aniRes.error) throw aniRes.error;
    if (stRes.error) throw stRes.error;

    const animalCount = (aniRes.data || []).filter(
      (a: any) => toUpperClean(a.propietario) === ownerName
    ).length;
    const stallionCount = (stRes.data || []).filter(
      (s: any) => toUpperClean(s.propietario) === ownerName
    ).length;
    const totalAssigned = animalCount + stallionCount;

    const cleanTarget = toUpperClean(reassignAnimalesTo);
    if (totalAssigned > 0 && !cleanTarget) {
      const err: any = new Error(
        `El ganadero "${existing.nombre_completo}" tiene ${totalAssigned} ejemplar(es) asignados en la campaña ${campanaVal}. Debe seleccionar un ganadero receptor para reasignarlos.`
      );
      err.statusCode = 400;
      throw err;
    }

    if (totalAssigned > 0 && cleanTarget) {
      await this.syncOwnerReferences({
        ownerId: id,
        campana: campanaVal,
        oldName: ownerName,
        newName: cleanTarget,
        includeHistoricalEntradasAndMovements: false,
      });
    }

    const { error } = await supabase.from('owners').delete().eq('id', id);
    if (error) throw error;
    return {
      deletedOwner: mapOwnerRow(existing),
      reassignedCount: totalAssigned,
    };
  },

  // 6. ASOCIACIONES
  async getAssociations(): Promise<Association[]> {
    const { data, error } = await supabase.from('associations').select('*').order('nombre', { ascending: true });
    if (error) throw error;
    return (data || []).map((r: any) => ({
      id: r.id,
      nombre: r.nombre,
      cif: r.cif,
      creadoEn: r.creado_en,
    }));
  },

  async saveAssociation(asoc: Association): Promise<Association> {
    const { data: existingAsoc } = await supabase
      .from('associations')
      .select('nombre')
      .eq('id', asoc.id)
      .maybeSingle();

    const row = {
      id: asoc.id,
      nombre: toUpperClean(asoc.nombre),
      cif: toUpperClean(asoc.cif),
      creado_en: asoc.creadoEn || new Date().toISOString(),
    };
    const { data, error } = await supabase.from('associations').upsert(row).select().single();
    if (error) throw error;

    // Si cambió el nombre de la asociación, propagar en cascada a todos los propietarios
    const previousNombre = existingAsoc?.nombre;
    if (previousNombre && previousNombre !== data.nombre) {
      const { error: cascadeErr } = await supabase
        .from('owners')
        .update({ asociacion: data.nombre })
        .eq('asociacion', previousNombre);
      if (cascadeErr) {
        console.warn('[saveAssociation] Aviso actualizando propietarios en cascada:', cascadeErr.message);
      }
    }

    return {
      id: data.id,
      nombre: data.nombre,
      cif: data.cif,
      creadoEn: data.creado_en,
    };
  },

  async deleteAssociation(id: string) {
    const { error } = await supabase.from('associations').delete().eq('id', id);
    if (error) throw error;
    return true;
  },

  // 7. SEMENTALES
  async getStallions(campana?: string): Promise<Stallion[]> {
    let query = supabase.from('stallions').select('*').order('nombre', { ascending: true });
    if (campana) query = query.eq('campana', campana);
    const { data, error } = await query;
    if (error) throw error;
    return (data || []).map(mapStallionRow);
  },

  async getStallionById(id: string): Promise<Stallion | null> {
    const { data, error } = await supabase.from('stallions').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data ? mapStallionRow(data) : null;
  },

  async saveStallion(stallion: Stallion): Promise<Stallion> {
    const existing = await this.getStallionById(stallion.id);
    const previousDocFiles = new Set(
      (existing?.documentos || [])
        .map((d) => extractStorageFilename(d?.url))
        .filter(Boolean)
    );
    const nextDocFiles = new Set(
      (stallion.documentos || [])
        .map((d) => extractStorageFilename(d?.url))
        .filter(Boolean)
    );

    const normalizedAnotaciones = (stallion.anotaciones || []).map((a) => ({
      ...a,
      texto: toUpperClean(a.texto),
    }));

    const row = {
      id: stallion.id,
      tipo: stallion.tipo,
      campana: stallion.campana,
      plaza_numero: toUpperClean(stallion.plazaNumero),
      nombre: toUpperClean(stallion.nombre),
      identificacion_chip: toUpperClean(stallion.identificacionChip),
      ueln: toUpperClean(stallion.ueln),
      propietario: toUpperClean(stallion.propietario),
      fecha_nacimiento: toUpperClean(stallion.fechaNacimiento),
      capa: normalizeCapa(stallion.capa),
      estado_aprobacion: stallion.estadoAprobacion || 'AUTORIZADO',
      estado_presencia: stallion.estadoPresencia === 'FUERA' ? 'FUERA' : 'DENTRO',
      fecha_entrada_marisma: toUpperNullable(stallion.fechaEntradaMarisma),
      fecha_salida_marisma: toUpperNullable(stallion.fechaSalidaMarisma),
      numero_yeguas_cubiertas: stallion.numeroYeguasCubiertas || 0,
      zona_marisma: toUpperClean(stallion.zonaMarisma),
      observaciones: toUpperClean(stallion.observaciones),
      documentos_json: JSON.stringify(stallion.documentos || []),
      anotaciones_json: JSON.stringify(normalizedAnotaciones),
    };
    const { data, error } = await supabase.from('stallions').upsert(row).select().single();
    if (error) throw error;

    for (const prevFile of previousDocFiles) {
      if (!nextDocFiles.has(prevFile) && !prevFile.startsWith('guia_')) {
        await this.deleteDocumentIfUnreferenced(prevFile, { excludeStallionId: stallion.id });
      }
    }

    return mapStallionRow(data);
  },

  async deleteStallion(id: string) {
    const stallion = await this.getStallionById(id);
    await this.cleanupEntityDocuments(id, stallion?.documentos, 'STALLION');

    const { error } = await supabase.from('stallions').delete().eq('id', id);
    if (error) throw error;
    return true;
  },

  // 8. MOVIMIENTOS
  async getMovements(campana?: string): Promise<Movement[]> {
    let query = supabase.from('movements').select('*').order('fecha', { ascending: false });
    if (campana) query = query.eq('campana', campana);
    const { data, error } = await query;
    if (error) throw error;
    return (data || []).map(mapMovementRow);
  },

  async saveMovement(movement: Movement): Promise<Movement> {
    const isStallion = /^SEM/i.test((movement.plazaNumero || '').trim());
    const row = {
      id: movement.id,
      animal_id: movement.animalId,
      campana: movement.campana || '',
      identificacion1: toUpperClean(movement.identificacion1),
      tipo_animal: movement.tipoAnimal,
      plaza_numero: toUpperClean(movement.plazaNumero),
      nombre_animal: movement.tipoAnimal === 'BOVINO' && !isStallion ? '' : toUpperClean(movement.nombreAnimal),
      propietario: toUpperClean(movement.propietario),
      tipo_movimiento: movement.tipoMovimiento,
      fecha: toUpperClean(movement.fecha),
      motivo: movement.motivo,
      numero_guia: toUpperClean(movement.numeroGuia),
      guarda_responsable: toUpperClean(movement.guardaResponsable),
      observaciones: toUpperClean(movement.observaciones),
      liberar_plaza: movement.liberarPlaza ? 1 : 0,
    };
    const { data, error } = await supabase.from('movements').upsert(row).select().single();
    if (error) throw error;
    return mapMovementRow(data);
  },

  async getMovementById(id: string): Promise<Movement | null> {
    const { data, error } = await supabase.from('movements').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data ? mapMovementRow(data) : null;
  },

  async deleteMovement(id: string): Promise<void> {
    const { error } = await supabase.from('movements').delete().eq('id', id);
    if (error) throw error;
  },

  // 9. AUDITORÍA
  async getAuditLogs(limit = 30): Promise<AuditLog[]> {
    const safeLimit = Math.min(Math.max(1, limit), 30);
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*')
      .order('fecha', { ascending: false })
      .order('id', { ascending: false })
      .limit(safeLimit);
    if (error) throw error;
    return (data || []).map(mapAuditLogRow);
  },

  async recordAudit(entry: {
    usuarioId?: string;
    usuarioNombre?: string;
    usuarioRol?: string;
    accion: string;
    entidad: string;
    entidadId?: string;
    detalles?: any;
    ip?: string;
  }) {
    const id = `aud-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const fecha = new Date().toISOString();
    const detallesJson =
      typeof entry.detalles === 'string'
        ? entry.detalles
        : entry.detalles
        ? JSON.stringify(entry.detalles)
        : null;

    const row = {
      id,
      fecha,
      usuario_id: entry.usuarioId || null,
      usuario_nombre: entry.usuarioNombre || 'Sistema',
      usuario_rol: entry.usuarioRol || 'ADMINISTRADOR',
      accion: entry.accion,
      entidad: entry.entidad,
      entidad_id: entry.entidadId || null,
      detalles_json: detallesJson,
      ip: entry.ip || null,
    };

    const { error } = await supabase.from('audit_logs').insert(row);
    if (error) {
      console.warn('Error registrando auditoría en Supabase:', error.message);
    }
  },

  // 10. ALMACENAMIENTO DE DOCUMENTOS (CLOUDFLARE R2)
  async uploadDocument(filename: string, buffer: Buffer, mimeType: string) {
    await uploadToR2(filename, buffer, mimeType);
    return { key: filename };
  },

  async downloadDocument(
    filename: string
  ): Promise<{ data: Buffer | null; contentType?: string; error: any }> {
    try {
      const result = await downloadFromR2(filename);
      if (!result) return { data: null, error: new Error('Documento no encontrado en R2') };
      return { data: result.buffer, contentType: result.contentType, error: null };
    } catch (error: any) {
      return { data: null, error };
    }
  },

  async downloadDocumentRange(filename: string, start: number, end: number): Promise<Buffer | null> {
    return await downloadRangeFromR2(filename, start, end);
  },

  async headDocument(filename: string) {
    return await headR2Object(filename);
  },

  async getPresignedUploadUrl(filename: string, mimeType: string, expiresIn = 300): Promise<string> {
    return await createR2PresignedUploadUrl(filename, mimeType, expiresIn);
  },

  async getPresignedDownloadUrl(
    filename: string,
    options: { expiresIn?: number; downloadFilename?: string; contentType?: string } = {}
  ): Promise<string> {
    return await createR2PresignedDownloadUrl(filename, options);
  },

  async listDocuments(prefix?: string) {
    return await listR2Objects(prefix);
  },

  async deleteDocument(filename: string) {
    await deleteFromR2(filename);
    return { key: filename };
  },

  async deleteDocuments(filenames: string[]) {
    if (!filenames || filenames.length === 0) return;
    await deleteManyFromR2(filenames);
  },

  // 11. MÓDULO ENTRADAS (COMUNICACIONES MARISMA DE HINOJOS - DOÑANA)
  async getEntradasRemesas(campana?: string): Promise<EntradaRemesa[]> {
    let query = supabase.from('entradas_remesas').select('*').order('creado_en', { ascending: false });
    if (campana) {
      query = query.eq('campana', campana);
    }
    const { data: remesasData, error: remError } = await query;
    if (remError) throw remError;
    if (!remesasData || remesasData.length === 0) return [];

    const remesaIds = remesasData.map((r: any) => r.id);

    // Obtener personas asociadas
    const { data: personasData, error: perError } = await supabase
      .from('entradas_personas')
      .select('*')
      .in('remesa_id', remesaIds)
      .order('orden_fila', { ascending: true });
    if (perError) throw perError;

    // Obtener animales asociados
    const { data: animalesData, error: aniError } = await supabase
      .from('entradas_animales')
      .select('*')
      .in('remesa_id', remesaIds);
    if (aniError) throw aniError;

    const mappedAnimales = (animalesData || []).map(mapEntradaAnimalRow);
    const mappedPersonas = (personasData || []).map((p: any) => {
      const pAnimals = mappedAnimales.filter((a) => a.personaEntradaId === p.id);
      return mapEntradaPersonaRow(p, pAnimals);
    });

    return remesasData.map((r: any) => {
      const rPersonas = mappedPersonas.filter((p) => p.remesaId === r.id);
      return mapEntradaRemesaRow(r, rPersonas);
    });
  },

  async getEntradaRemesaById(id: string): Promise<EntradaRemesa | null> {
    const { data: remesaData, error: remError } = await supabase
      .from('entradas_remesas')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (remError) throw remError;
    if (!remesaData) return null;

    const { data: personasData, error: perError } = await supabase
      .from('entradas_personas')
      .select('*')
      .eq('remesa_id', id)
      .order('orden_fila', { ascending: true });
    if (perError) throw perError;

    const { data: animalesData, error: aniError } = await supabase
      .from('entradas_animales')
      .select('*')
      .eq('remesa_id', id);
    if (aniError) throw aniError;

    const mappedAnimales = (animalesData || []).map(mapEntradaAnimalRow);
    const mappedPersonas = (personasData || []).map((p: any) => {
      const pAnimals = mappedAnimales.filter((a) => a.personaEntradaId === p.id);
      return mapEntradaPersonaRow(p, pAnimals);
    });

    return mapEntradaRemesaRow(remesaData, mappedPersonas);
  },

  async cleanupGuiaArchivo(params: {
    guiaArchivoUrl?: string | null;
    guiaDocumentoId?: string | null;
    animalId?: string | null;
    excludeRemesaId?: string;
  }): Promise<boolean> {
    const { guiaArchivoUrl, guiaDocumentoId, animalId, excludeRemesaId } = params;
    if (!guiaArchivoUrl) return false;

    const filename = path.basename(guiaArchivoUrl.split('?')[0]);
    if (!filename) return false;

    // Comprobar si otra remesa en entradas_animales sigue referenciando este mismo archivo
    let refQuery = supabase
      .from('entradas_animales')
      .select('id')
      .eq('guia_archivo_url', guiaArchivoUrl)
      .limit(1);
    if (excludeRemesaId) {
      refQuery = refQuery.neq('remesa_id', excludeRemesaId);
    }
    const { data: remainingRefs } = await refQuery;
    if (remainingRefs && remainingRefs.length > 0) {
      return false;
    }

    // 1. Borrar del almacenamiento en la nube (Cloudflare R2)
    try {
      await this.deleteDocument(filename);
    } catch (storageErr: any) {
      console.warn(`[cleanupGuiaArchivo] Aviso al borrar archivo remoto ${filename}:`, storageErr.message);
    }

    // 2. Borrar de almacenamiento local si existiera
    try {
      const localPath = path.resolve(process.cwd(), 'uploads', 'documents', filename);
      if (fs.existsSync(localPath)) {
        fs.unlinkSync(localPath);
      }
    } catch (localErr: any) {
      console.warn(`[cleanupGuiaArchivo] Aviso al borrar archivo local ${filename}:`, localErr.message);
    }

    // 3. Retirar la guía de la ficha del animal en animal.documentos
    const candidateAnimalIds = new Set<string>();
    if (animalId) candidateAnimalIds.add(animalId);
    try {
      const escapedFilename = escapeLikePattern(filename);
      const { data: matchedAnimals } = await supabase
        .from('animals')
        .select('id')
        .ilike('documentos_json', `%${escapedFilename}%`);
      for (const m of matchedAnimals || []) {
        if (m?.id) candidateAnimalIds.add(m.id);
      }
    } catch (searchErr: any) {
      console.warn(`[cleanupGuiaArchivo] Aviso buscando animales con ${filename}:`, searchErr.message);
    }

    for (const targetAnimalId of candidateAnimalIds) {
      try {
        const animal = await this.getAnimalById(targetAnimalId);
        if (animal && Array.isArray(animal.documentos)) {
          const filtered = animal.documentos.filter(
            (d: any) => d.id !== guiaDocumentoId && d.url !== guiaArchivoUrl
          );
          if (filtered.length !== animal.documentos.length) {
            animal.documentos = filtered;
            await this.saveAnimal(animal);
          }
        }
      } catch (aniErr: any) {
        console.warn(`[cleanupGuiaArchivo] Aviso al limpiar ficha animal ${targetAnimalId}:`, aniErr.message);
      }
    }

    return true;
  },

  async saveEntradaRemesa(remesa: EntradaRemesa): Promise<EntradaRemesa> {
    // Capturar versión previa para detectar cambios reales y guías anteriores
    const existing = await this.getEntradaRemesaById(remesa.id);
    const { data: previousAnimales } = await supabase
      .from('entradas_animales')
      .select('animal_id, guia_documento_id, guia_archivo_url')
      .eq('remesa_id', remesa.id);

    const normalizeEntradaSnapshot = (r: EntradaRemesa) =>
      JSON.stringify({
        campana: r.campana || '2025-2026',
        tipoRemesa: r.tipoRemesa || 'ORDINARIA',
        tituloOficial: toUpperClean(r.tituloOficial),
        fechas: r.fechas || [],
        diasTexto: r.diasTexto || '',
        observacionesGenerales: toUpperClean(r.observacionesGenerales),
        personas: (r.personas || []).map((p) => ({
          fecha: p.fecha || '',
          diaSemana: p.diaSemana || '',
          ordenFila: p.ordenFila ?? 0,
          esTitular: Boolean(p.esTitular),
          nombreApellidos: toUpperClean(p.nombreApellidos),
          dni: toUpperClean(p.dni),
          faena: toUpperClean(p.faena),
          matriculas: toUpperClean(p.matriculas),
          observacionesRaw: toUpperClean(p.observacionesRaw),
          animales: (p.animales || []).map((a) => ({
            animalId: a.animalId || '',
            plazaNumero: toUpperClean(a.plazaNumero),
            identificacionChip: toUpperClean(a.identificacionChip),
            nombreAnimal: toUpperClean(a.nombreAnimal),
            faena: toUpperClean(a.faena),
            guiaArchivoUrl: a.guiaArchivoUrl || '',
            guiaArchivoNombre: a.guiaArchivoNombre || '',
          })),
        })),
      });

    const isSameContentAsExisting =
      existing &&
      normalizeEntradaSnapshot(existing) === normalizeEntradaSnapshot(remesa);

    const isManualReconfirmation =
      Boolean(remesa.fechaEnvioEmail) &&
      remesa.fechaEnvioEmail !== existing?.fechaEnvioEmail;

    const nowIso = new Date().toISOString();
    let effectiveActualizadoEn = nowIso;
    let effectiveFechaEnvioEmail = remesa.fechaEnvioEmail || null;

    if (isManualReconfirmation) {
      effectiveFechaEnvioEmail = nowIso;
      effectiveActualizadoEn = nowIso;
    } else if (
      existing &&
      existing.estado === 'ENVIADO' &&
      remesa.estado === 'ENVIADO' &&
      isSameContentAsExisting
    ) {
      // No hubo cambios reales (ej. al descargar XLSX): conservar marca temporal para no falsear "modificada"
      effectiveActualizadoEn = existing.actualizadoEn || nowIso;
    }

    const remesaRow = {
      id: remesa.id,
      campana: remesa.campana || '2025-2026',
      tipo_remesa: remesa.tipoRemesa || 'ORDINARIA',
      titulo_oficial: toUpperClean(remesa.tituloOficial),
      fechas_json: JSON.stringify(remesa.fechas || []),
      dias_texto: remesa.diasTexto || '',
      estado: remesa.estado || 'BORRADOR',
      archivo_ods_nombre: remesa.archivoOdsNombre || null,
      archivo_ods_url: remesa.archivoOdsUrl || null,
      fecha_envio_email: effectiveFechaEnvioEmail,
      destinatarios_email: remesa.destinatariosEmail || null,
      observaciones_generales: toUpperNullable(remesa.observacionesGenerales),
      creado_por_usuario_id: remesa.creadoPorUsuarioId || null,
      creado_por_nombre: remesa.creadoPorNombre || null,
      creado_en: remesa.creadoEn || nowIso,
      actualizado_en: effectiveActualizadoEn,
    };

    const { error: remError } = await supabase
      .from('entradas_remesas')
      .upsert(remesaRow, { onConflict: 'id' });
    if (remError) throw remError;

    // Eliminar personas y animales anteriores para reemplazar por la versión limpia actualizada
    await supabase.from('entradas_animales').delete().eq('remesa_id', remesa.id);
    await supabase.from('entradas_personas').delete().eq('remesa_id', remesa.id);

    if (remesa.personas && remesa.personas.length > 0) {
      const personasRows = remesa.personas.map((p, idx) => ({
        id: p.id,
        remesa_id: remesa.id,
        dia_semana: toUpperClean(p.diaSemana),
        fecha: p.fecha,
        es_titular: p.esTitular ? 1 : 0,
        titular_id: p.titularId || null,
        dni: toUpperNullable(p.dni),
        nombre_apellidos: toUpperClean(p.nombreApellidos),
        owner_id: p.ownerId || null,
        faena: toUpperClean(p.faena),
        finca: toUpperClean(p.finca) || 'MARISMA DE HINOJOS',
        matriculas: toUpperNullable(p.matriculas),
        telefono: toUpperNullable(p.telefono),
        observaciones_raw: toUpperNullable(p.observacionesRaw),
        orden_fila: idx,
      }));

      const { error: perError } = await supabase.from('entradas_personas').insert(personasRows);
      if (perError) throw perError;

      // Extraer e insertar todos los animales de las personas
      const allAnimalesRows: any[] = [];
      for (const p of remesa.personas) {
        if (p.animales && p.animales.length > 0) {
          for (const a of p.animales) {
            allAnimalesRows.push({
              id: a.id,
              remesa_id: remesa.id,
              persona_entrada_id: p.id,
              animal_id: a.animalId || null,
              es_manual: a.esManual ? 1 : 0,
              plaza_numero: toUpperClean(a.plazaNumero),
              identificacion_chip: toUpperClean(a.identificacionChip),
              nombre_animal: toUpperNullable(a.nombreAnimal),
              propietario_nombre: toUpperNullable(a.propietarioNombre),
              faena: toUpperClean(a.faena),
              guia_documento_id: a.guiaDocumentoId || null,
              guia_archivo_url: a.guiaArchivoUrl || null,
              guia_archivo_nombre: a.guiaArchivoNombre || null,
              creado_en: a.creadoEn || new Date().toISOString(),
            });
          }
        }
      }

      if (allAnimalesRows.length > 0) {
        const { error: aniError } = await supabase.from('entradas_animales').insert(allAnimalesRows);
        if (aniError) throw aniError;
      }
    }

    // Limpiar de R2 y fichas de animales las guías que se retiraron o sustituyeron en esta remesa
    const nextGuiaUrls = new Set<string>();
    for (const p of remesa.personas || []) {
      for (const a of p.animales || []) {
        if (a.guiaArchivoUrl) nextGuiaUrls.add(a.guiaArchivoUrl);
      }
    }
    for (const prev of previousAnimales || []) {
      if (prev.guia_archivo_url && !nextGuiaUrls.has(prev.guia_archivo_url)) {
        await this.cleanupGuiaArchivo({
          guiaArchivoUrl: prev.guia_archivo_url,
          guiaDocumentoId: prev.guia_documento_id,
          animalId: prev.animal_id,
          excludeRemesaId: remesa.id,
        });
      }
    }

    return (await this.getEntradaRemesaById(remesa.id)) || remesa;
  },

  async updateEntradaRemesaEstado(
    id: string,
    updates: {
      estado: EstadoRemesa;
      fechaEnvioEmail?: string | null;
      destinatariosEmail?: string | null;
      archivoOdsNombre?: string | null;
      archivoOdsUrl?: string | null;
    }
  ): Promise<void> {
    const rowUpdates: Record<string, any> = {
      estado: updates.estado,
      actualizado_en: new Date().toISOString(),
    };
    if (updates.fechaEnvioEmail !== undefined) rowUpdates.fecha_envio_email = updates.fechaEnvioEmail;
    if (updates.destinatariosEmail !== undefined) rowUpdates.destinatarios_email = updates.destinatariosEmail;
    if (updates.archivoOdsNombre !== undefined) rowUpdates.archivo_ods_nombre = updates.archivoOdsNombre;
    if (updates.archivoOdsUrl !== undefined) rowUpdates.archivo_ods_url = updates.archivoOdsUrl;

    const { error } = await supabase
      .from('entradas_remesas')
      .update(rowUpdates)
      .eq('id', id);
    if (error) throw error;
  },

  async deleteEntradaRemesa(id: string): Promise<void> {
    try {
      // 0. Si la remesa tenía un archivo ODS persistido, eliminarlo del hosting y disco local
      const { data: remRow } = await supabase
        .from('entradas_remesas')
        .select('archivo_ods_url')
        .eq('id', id)
        .maybeSingle();

      if (remRow?.archivo_ods_url) {
        const parts = remRow.archivo_ods_url.split('/');
        const odsFilename = parts[parts.length - 1];
        if (odsFilename) {
          try {
            await this.deleteDocument(odsFilename);
          } catch (storageErr: any) {
            console.warn(`[deleteEntradaRemesa] Aviso al borrar ODS remoto ${odsFilename}:`, storageErr.message);
          }
          try {
            const localDocsDir = path.resolve(process.cwd(), 'uploads', 'documents');
            const localOdsPath = path.join(localDocsDir, odsFilename);
            if (fs.existsSync(localOdsPath)) {
              fs.unlinkSync(localOdsPath);
            }
          } catch (localErr: any) {
            console.warn(`[deleteEntradaRemesa] Aviso al borrar ODS local ${odsFilename}:`, localErr.message);
          }
        }
      }

      // 1. Obtener animales de esta remesa que tengan guía de traslado para borrar los ficheros del hosting
      const { data: aniRows } = await supabase
        .from('entradas_animales')
        .select('id, animal_id, guia_documento_id, guia_archivo_url')
        .eq('remesa_id', id);

      if (aniRows && aniRows.length > 0) {
        for (const row of aniRows) {
          await this.cleanupGuiaArchivo({
            guiaArchivoUrl: row.guia_archivo_url,
            guiaDocumentoId: row.guia_documento_id,
            animalId: row.animal_id,
            excludeRemesaId: id,
          });
        }
      }
    } catch (cleanErr: any) {
      console.warn(`[deleteEntradaRemesa] Error general en limpieza de archivos para remesa ${id}:`, cleanErr.message);
    }

    // 2. Eliminar la remesa (por cascada elimina entradas_personas y entradas_animales)
    const { error } = await supabase.from('entradas_remesas').delete().eq('id', id);
    if (error) throw error;
  },

  async getEntradasByAnimalId(animalId: string): Promise<any[]> {
    const animal = await this.getAnimalById(animalId);
    const selectClause =
      '*, entradas_remesas(titulo_oficial, dias_texto, estado, fecha_envio_email, fechas_json), entradas_personas(nombre_apellidos, matriculas, fecha, dia_semana)';

    const byAnimalIdPromise = supabase
      .from('entradas_animales')
      .select(selectClause)
      .eq('animal_id', animal ? animal.id : animalId)
      .order('creado_en', { ascending: false });

    const byChipPromise =
      animal && animal.identificacion1
        ? supabase
            .from('entradas_animales')
            .select(selectClause)
            .eq('identificacion_chip', animal.identificacion1)
            .order('creado_en', { ascending: false })
        : Promise.resolve({ data: [] as any[], error: null });

    const [byAnimalRes, byChipRes] = await Promise.all([byAnimalIdPromise, byChipPromise]);
    if (byAnimalRes.error) throw byAnimalRes.error;
    if (byChipRes.error) throw byChipRes.error;

    const mergedById = new Map<string, any>();
    for (const row of [...(byAnimalRes.data || []), ...(byChipRes.data || [])]) {
      if (row?.id && !mergedById.has(row.id)) {
        mergedById.set(row.id, row);
      }
    }

    return Array.from(mergedById.values()).sort((a, b) =>
      String(b.creado_en || '').localeCompare(String(a.creado_en || ''))
    );
  },

  // 12. RESTAURACIÓN DE COPIAS DE SEGURIDAD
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
      settings: 0,
    };

    // 1. Campañas
    if (Array.isArray(backupData.campaigns)) {
      for (const c of backupData.campaigns) {
        const nombre = typeof c === 'string' ? c : c.nombre;
        if (nombre) {
          await supabase.from('campaigns').upsert(
            { nombre, activa: 0, creado_en: new Date().toISOString() },
            { onConflict: 'nombre' }
          );
          counts.campaigns++;
        }
      }
    }

    // 2. Asociaciones
    if (Array.isArray(backupData.associations)) {
      for (const a of backupData.associations) {
        if (a && a.id && a.nombre) {
          await this.saveAssociation(a);
          counts.associations++;
        }
      }
    }

    // 3. Propietarios
    if (Array.isArray(backupData.owners)) {
      for (const o of backupData.owners) {
        if (o && o.id && o.nombreCompleto) {
          await this.saveOwner(o);
          counts.owners++;
        }
      }
    }

    // 4. Sementales
    if (Array.isArray(backupData.stallions)) {
      for (const s of backupData.stallions) {
        if (s && s.id) {
          await this.saveStallion(s);
          counts.stallions++;
        }
      }
    }

    // 5. Animales
    if (Array.isArray(backupData.animals)) {
      for (const an of backupData.animals) {
        if (an && an.id && an.plazaNumero !== undefined) {
          await this.saveAnimal(an);
          counts.animals++;
        }
      }
    }

    // 6. Movimientos
    if (Array.isArray(backupData.movements)) {
      for (const m of backupData.movements) {
        if (m && m.id && m.animalId) {
          await this.saveMovement(m);
          counts.movements++;
        }
      }
    }

    // 7. Configuración (preservando credenciales sensibles existentes y validando destinos externos)
    if (backupData.settings && typeof backupData.settings === 'object') {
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
        await this.setSetting(key, val);
        counts.settings++;
      }
    }

    return { restoredCounts: counts };
  },

  // ============================================================================
  // 10. MÓDULO PIGGAN (AISLADO)
  // ============================================================================

  async getPigganSnapshot(especie: AnimalType): Promise<{
    meta: PigganImportMeta | null;
    animals: PigganAnimalRecord[];
  }> {
    const { data: importRow, error: importErr } = await supabase
      .from('piggan_imports')
      .select('*')
      .eq('especie', especie)
      .maybeSingle();

    if (importErr) throw importErr;
    if (!importRow) {
      return { meta: null, animals: [] };
    }

    // Paginar de 1000 en 1000 para no truncar listados grandes (>1000 animales)
    const allRows: any[] = [];
    const pageSize = 1000;
    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from('piggan_animals')
        .select('*')
        .eq('especie', especie)
        .order('pagina_pdf', { ascending: true })
        .order('numero_fila', { ascending: true })
        .range(from, from + pageSize - 1);

      if (error) throw error;
      if (!data || data.length === 0) break;
      allRows.push(...data);
      if (data.length < pageSize) break;
      from += pageSize;
    }

    let resumen: any = undefined;
    try {
      resumen = importRow.resumen_json ? JSON.parse(importRow.resumen_json) : undefined;
    } catch {
      resumen = undefined;
    }

    const meta: PigganImportMeta = {
      especie: importRow.especie as AnimalType,
      archivoNombre: importRow.archivo_nombre,
      fechaImportacion: importRow.fecha_importacion,
      fechaDocumento: importRow.fecha_documento || undefined,
      explotacionCodigo: importRow.explotacion_codigo || undefined,
      totalRegistros: Number(importRow.total_registros) || allRows.length,
      totalPaginas: Number(importRow.total_paginas) || 0,
      proveedorIa: importRow.proveedor_ia || undefined,
      modeloIa: importRow.modelo_ia || undefined,
      usuarioNombre: importRow.usuario_nombre || undefined,
      resumen,
      actualizadoEn: importRow.actualizado_en,
    };

    const animals: PigganAnimalRecord[] = allRows.map((row: any) => {
      let alertas: string[] = [];
      let extra: Record<string, any> | undefined = undefined;
      try {
        if (row.alertas_json) alertas = JSON.parse(row.alertas_json);
      } catch {}
      try {
        if (row.extra_json) extra = JSON.parse(row.extra_json);
      } catch {}

      return {
        id: row.id,
        especie: row.especie as AnimalType,
        numeroFila: Number(row.numero_fila) || 0,
        paginaPdf: Number(row.pagina_pdf) || 1,
        identificadorPrincipal: row.identificador_principal || '',
        identificadorSecundario: row.identificador_secundario || '',
        nombre: row.nombre || '',
        especieTexto: row.especie_texto || undefined,
        morfotipo: row.morfotipo || undefined,
        sexo: (row.sexo || '') as 'H' | 'M' | '',
        fechaNacimiento: row.fecha_nacimiento || undefined,
        capa: row.capa || undefined,
        estadoActual: row.estado_actual || undefined,
        origen: row.origen || undefined,
        explotacionNacimiento: row.explotacion_nacimiento || undefined,
        fechaEntradaExplotacion: row.fecha_entrada_explotacion || undefined,
        fechaIdentificacion: row.fecha_identificacion || undefined,
        madre: row.madre || undefined,
        propietarioDniCif: row.propietario_dni_cif || '',
        propietarioNombre: row.propietario_nombre || '',
        vacunadoLenguaAzul: Boolean(row.vacunado_lengua_azul),
        fechaVacunacionLenguaAzul: row.fecha_vacunacion_lengua_azul || undefined,
        bajaAnimal: row.baja_animal || undefined,
        paisesEngorde: row.paises_engorde || undefined,
        fechaExpedicionDib: row.fecha_expedicion_dib || undefined,
        alertas,
        extra,
      };
    });

    return { meta, animals };
  },

  async replacePigganSnapshot(meta: PigganImportMeta, animals: PigganAnimalRecord[]): Promise<void> {
    const nowIso = new Date().toISOString();
    const { error: importErr } = await supabase.from('piggan_imports').upsert({
      especie: meta.especie,
      archivo_nombre: meta.archivoNombre,
      fecha_importacion: meta.fechaImportacion || nowIso,
      fecha_documento: meta.fechaDocumento || null,
      explotacion_codigo: meta.explotacionCodigo || null,
      total_registros: animals.length,
      total_paginas: meta.totalPaginas || 0,
      proveedor_ia: meta.proveedorIa || null,
      modelo_ia: meta.modeloIa || null,
      usuario_nombre: meta.usuarioNombre || null,
      resumen_json: meta.resumen ? JSON.stringify(meta.resumen) : null,
      actualizado_en: nowIso,
    });
    if (importErr) throw importErr;

    const { error: delErr } = await supabase
      .from('piggan_animals')
      .delete()
      .eq('especie', meta.especie);
    if (delErr) throw delErr;

    if (animals.length === 0) return;

    const chunkSize = 200;
    for (let i = 0; i < animals.length; i += chunkSize) {
      const slice = animals.slice(i, i + chunkSize).map((a, idx) => ({
        id: a.id || `pg_${meta.especie.toLowerCase()}_${i + idx}_${Date.now().toString(36)}`,
        especie: meta.especie,
        numero_fila: Number(a.numeroFila) || i + idx + 1,
        pagina_pdf: Number(a.paginaPdf) || 1,
        identificador_principal: (a.identificadorPrincipal || '').trim().toUpperCase(),
        identificador_secundario: (a.identificadorSecundario || '').trim().toUpperCase(),
        nombre: (a.nombre || '').trim(),
        especie_texto: a.especieTexto || null,
        morfotipo: a.morfotipo || null,
        sexo: a.sexo || '',
        fecha_nacimiento: a.fechaNacimiento || null,
        capa: a.capa || null,
        estado_actual: a.estadoActual || null,
        origen: a.origen || null,
        explotacion_nacimiento: a.explotacionNacimiento || null,
        fecha_entrada_explotacion: a.fechaEntradaExplotacion || null,
        fecha_identificacion: a.fechaIdentificacion || null,
        madre: a.madre || null,
        propietario_dni_cif: (a.propietarioDniCif || '').trim().toUpperCase(),
        propietario_nombre: (a.propietarioNombre || '').trim(),
        vacunado_lengua_azul: a.vacunadoLenguaAzul ? 1 : 0,
        fecha_vacunacion_lengua_azul: a.fechaVacunacionLenguaAzul || null,
        baja_animal: a.bajaAnimal || null,
        paises_engorde: a.paisesEngorde || null,
        fecha_expedicion_dib: a.fechaExpedicionDib || null,
        alertas_json: a.alertas && a.alertas.length > 0 ? JSON.stringify(a.alertas) : null,
        extra_json: a.extra ? JSON.stringify(a.extra) : null,
      }));

      const { error: insErr } = await supabase.from('piggan_animals').insert(slice);
      if (insErr) throw insErr;
    }
  },

  async getPigganLookupRecords(especie: AnimalType): Promise<{
    meta: Pick<PigganImportMeta, 'especie' | 'archivoNombre' | 'fechaImportacion' | 'fechaDocumento' | 'totalRegistros'> | null;
    animals: Array<
      Pick<
        PigganAnimalRecord,
        | 'id'
        | 'especie'
        | 'numeroFila'
        | 'paginaPdf'
        | 'identificadorPrincipal'
        | 'identificadorSecundario'
        | 'nombre'
        | 'sexo'
        | 'fechaNacimiento'
        | 'capa'
        | 'propietarioDniCif'
        | 'propietarioNombre'
      >
    >;
  }> {
    const { data: importRow, error: importErr } = await supabase
      .from('piggan_imports')
      .select('especie, archivo_nombre, fecha_importacion, fecha_documento, total_registros')
      .eq('especie', especie)
      .maybeSingle();

    if (importErr) throw importErr;
    if (!importRow) {
      return { meta: null, animals: [] };
    }

    const allRows: any[] = [];
    const pageSize = 1000;
    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from('piggan_animals')
        .select(
          'id, especie, numero_fila, pagina_pdf, identificador_principal, identificador_secundario, nombre, sexo, fecha_nacimiento, capa, propietario_dni_cif, propietario_nombre'
        )
        .eq('especie', especie)
        .order('pagina_pdf', { ascending: true })
        .order('numero_fila', { ascending: true })
        .range(from, from + pageSize - 1);

      if (error) throw error;
      if (!data || data.length === 0) break;
      allRows.push(...data);
      if (data.length < pageSize) break;
      from += pageSize;
    }

    return {
      meta: {
        especie: importRow.especie as AnimalType,
        archivoNombre: importRow.archivo_nombre,
        fechaImportacion: importRow.fecha_importacion,
        fechaDocumento: importRow.fecha_documento || undefined,
        totalRegistros: Number(importRow.total_registros) || allRows.length,
      },
      animals: allRows.map((row: any) => ({
        id: row.id,
        especie: row.especie as AnimalType,
        numeroFila: Number(row.numero_fila) || 0,
        paginaPdf: Number(row.pagina_pdf) || 1,
        identificadorPrincipal: row.identificador_principal || '',
        identificadorSecundario: row.identificador_secundario || '',
        nombre: row.nombre || '',
        sexo: (row.sexo || '') as 'H' | 'M' | '',
        fechaNacimiento: row.fecha_nacimiento || undefined,
        capa: row.capa || undefined,
        propietarioDniCif: row.propietario_dni_cif || '',
        propietarioNombre: row.propietario_nombre || '',
      })),
    };
  },

  async clearPigganSnapshot(especie: AnimalType): Promise<void> {
    const { error } = await supabase.from('piggan_imports').delete().eq('especie', especie);
    if (error) throw error;
  },
};
