import { supabase } from '../supabaseClient.js';
import type { Stallion } from '../../src/types/marisma.js';
import { mapStallionRow } from '../mappers.js';
import {
  toUpperClean,
  toUpperNullable,
  normalizeCapa,
  extractStorageFilename,
  sanitizeAnimalDocuments,
  fetchAllPages,
  resolveOwnerIdByName,
} from './helpers.js';
import { storageRepo } from './storage.repo.js';
import { settingsRepo } from './settings.repo.js';

export const stallionsRepo = {
  // 7. SEMENTALES
  async getStallions(campana?: string): Promise<Stallion[]> {
    const data = await fetchAllPages<any>((from, to) => {
      let query = supabase
        .from('stallions')
        .select('*')
        .order('nombre', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to);
      if (campana) query = query.eq('campana', campana);
      return query;
    });
    return data.map(mapStallionRow);
  },

  async getStallionById(id: string): Promise<Stallion | null> {
    const { data, error } = await supabase.from('stallions').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data ? mapStallionRow(data) : null;
  },

  async saveStallion(stallion: Stallion): Promise<Stallion> {
    const existing = await stallionsRepo.getStallionById(stallion.id);
    const previousDocFiles = new Set(
      (existing?.documentos || [])
        .map((d) => extractStorageFilename(d?.url))
        .filter(Boolean)
    );
    const sanitizedDocs = sanitizeAnimalDocuments(stallion.documentos);
    const nextDocFiles = new Set(
      sanitizedDocs
        .map((d) => extractStorageFilename(d?.url))
        .filter(Boolean)
    );

    const normalizedAnotaciones = (stallion.anotaciones || []).map((a) => ({
      ...a,
      texto: toUpperClean(a.texto),
    }));

    const ownerId = await resolveOwnerIdByName(stallion.campana, stallion.propietario);

    const row = {
      id: stallion.id,
      tipo: stallion.tipo,
      campana: stallion.campana,
      plaza_numero: toUpperClean(stallion.plazaNumero),
      nombre: toUpperClean(stallion.nombre),
      identificacion_chip: toUpperClean(stallion.identificacionChip),
      ueln: toUpperClean(stallion.ueln),
      propietario: toUpperClean(stallion.propietario),
      owner_id: ownerId,
      fecha_nacimiento: toUpperClean(stallion.fechaNacimiento),
      capa: normalizeCapa(stallion.capa),
      estado_aprobacion: stallion.estadoAprobacion || 'AUTORIZADO',
      estado_presencia: stallion.estadoPresencia === 'FUERA' ? 'FUERA' : 'DENTRO',
      fecha_entrada_marisma: toUpperNullable(stallion.fechaEntradaMarisma),
      fecha_salida_marisma: toUpperNullable(stallion.fechaSalidaMarisma),
      numero_yeguas_cubiertas: stallion.numeroYeguasCubiertas || 0,
      zona_marisma: toUpperClean(stallion.zonaMarisma),
      observaciones: toUpperClean(stallion.observaciones),
      documentos_json: JSON.stringify(sanitizedDocs),
      anotaciones_json: JSON.stringify(normalizedAnotaciones),
      saneamiento1: stallion.tipo === 'BOVINO' && stallion.saneamiento1 ? 1 : 0,
      saneamiento2: stallion.tipo === 'BOVINO' && stallion.saneamiento2 ? 1 : 0,
    };
    const { data, error } = await supabase.from('stallions').upsert(row).select().single();
    if (error) throw error;

    for (const prevFile of previousDocFiles) {
      if (!nextDocFiles.has(prevFile) && !prevFile.startsWith('guia_')) {
        await storageRepo.deleteDocumentIfUnreferenced(prevFile, { excludeStallionId: stallion.id });
      }
    }

    return mapStallionRow(data);
  },

  async deleteStallion(id: string) {
    const stallion = await stallionsRepo.getStallionById(id);
    await storageRepo.cleanupEntityDocuments(id, stallion?.documentos, 'STALLION');

    const { error } = await supabase.from('stallions').delete().eq('id', id);
    if (error) throw error;
    return true;
  },

  async updateStallionSaneamiento(
    id: string,
    patch: { saneamiento1?: boolean; saneamiento2?: boolean }
  ): Promise<Stallion> {
    const existing = await stallionsRepo.getStallionById(id);
    if (!existing) {
      const err: any = new Error('Semental no encontrado.');
      err.statusCode = 404;
      throw err;
    }
    if (existing.tipo !== 'BOVINO') {
      const err: any = new Error('El control de saneamientos solo aplica a sementales bovinos.');
      err.statusCode = 400;
      throw err;
    }

    const dates = await settingsRepo.getCampaignSaneamiento(existing.campana);
    if (patch.saneamiento1 === true && !dates.saneamiento1Fecha) {
      const err: any = new Error(
        'Debe establecer primero la fecha del 1º saneamiento en la campaña antes de marcar sementales.'
      );
      err.statusCode = 400;
      throw err;
    }
    if (patch.saneamiento2 === true && !dates.saneamiento2Fecha) {
      const err: any = new Error(
        'Debe establecer primero la fecha del 2º saneamiento en la campaña antes de marcar sementales.'
      );
      err.statusCode = 400;
      throw err;
    }

    const payload: Record<string, any> = {};
    if (typeof patch.saneamiento1 === 'boolean') {
      payload.saneamiento1 = patch.saneamiento1 ? 1 : 0;
    }
    if (typeof patch.saneamiento2 === 'boolean') {
      payload.saneamiento2 = patch.saneamiento2 ? 1 : 0;
    }

    const { data, error } = await supabase
      .from('stallions')
      .update(payload)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapStallionRow(data);
  },

};
