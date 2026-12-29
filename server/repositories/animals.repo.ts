import { supabase } from '../supabaseClient.js';
import type { Animal } from '../../src/types/marisma.js';
import { mapAnimalRow } from '../mappers.js';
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

export const animalsRepo = {
  // 4. ANIMALES
  async getAnimals(campana?: string, tipo?: string): Promise<Animal[]> {
    const data = await fetchAllPages<any>((from, to) => {
      let query = supabase
        .from('animals')
        .select('*')
        .order('plaza_numero', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to);
      if (campana) query = query.eq('campana', campana);
      if (tipo) query = query.eq('tipo', tipo);
      return query;
    });
    return data.map(mapAnimalRow);
  },

  async getAnimalById(id: string): Promise<Animal | null> {
    const { data, error } = await supabase.from('animals').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data ? mapAnimalRow(data) : null;
  },

  async saveAnimal(animal: Animal): Promise<Animal> {
    const existing = await animalsRepo.getAnimalById(animal.id);
    const previousDocFiles = new Set(
      (existing?.documentos || [])
        .map((d) => extractStorageFilename(d?.url))
        .filter(Boolean)
    );
    const sanitizedDocs = sanitizeAnimalDocuments(animal.documentos);
    const nextDocFiles = new Set(
      sanitizedDocs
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

    const ownerId = await resolveOwnerIdByName(animal.campana, animal.propietario);

    const row = {
      id: animal.id,
      tipo: animal.tipo,
      campana: animal.campana,
      plaza_numero: toUpperClean(animal.plazaNumero),
      propietario: toUpperClean(animal.propietario),
      owner_id: ownerId,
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
      documentos_json: JSON.stringify(sanitizedDocs),
      anotaciones_json: JSON.stringify(normalizedAnotaciones),
      saneamiento1:
        animal.tipo === 'BOVINO' &&
        !animal.esPlazaVacante &&
        animal.estadoPresencia !== 'PLAZA_VACANTE' &&
        animal.saneamiento1
          ? 1
          : 0,
      saneamiento2:
        animal.tipo === 'BOVINO' &&
        !animal.esPlazaVacante &&
        animal.estadoPresencia !== 'PLAZA_VACANTE' &&
        animal.saneamiento2
          ? 1
          : 0,
      creado_en: animal.creadoEn || new Date().toISOString(),
      actualizado_en: new Date().toISOString(),
    };

    const { data, error } = await supabase.from('animals').upsert(row).select().single();
    if (error) {
      if (error.code === '23505') {
        const dupErr: any = new Error(
          `La plaza ${row.plaza_numero} ya está ocupada en la campaña ${row.campana}.`
        );
        dupErr.statusCode = 409;
        throw dupErr;
      }
      throw error;
    }

    // Si se quitaron documentos desde la ficha, borrarlos de R2 solo cuando ya no queden referencias
    for (const prevFile of previousDocFiles) {
      if (!nextDocFiles.has(prevFile) && !prevFile.startsWith('guia_')) {
        await storageRepo.deleteDocumentIfUnreferenced(prevFile, { excludeAnimalId: animal.id });
      }
    }

    return mapAnimalRow(data);
  },


  async deleteAnimal(id: string) {
    const animal = await animalsRepo.getAnimalById(id);
    await storageRepo.cleanupEntityDocuments(id, animal?.documentos, 'ANIMAL');

    const { error } = await supabase.from('animals').delete().eq('id', id);
    if (error) throw error;
    return true;
  },

  async updateAnimalSaneamiento(
    id: string,
    patch: { saneamiento1?: boolean; saneamiento2?: boolean }
  ): Promise<Animal> {
    const existing = await animalsRepo.getAnimalById(id);
    if (!existing) {
      const err: any = new Error('Animal no encontrado.');
      err.statusCode = 404;
      throw err;
    }
    if (existing.tipo !== 'BOVINO') {
      const err: any = new Error('El control de saneamientos solo aplica a ganado bovino.');
      err.statusCode = 400;
      throw err;
    }
    if (existing.esPlazaVacante || existing.estadoPresencia === 'PLAZA_VACANTE') {
      const err: any = new Error('No se puede marcar el saneamiento en una plaza vacante.');
      err.statusCode = 400;
      throw err;
    }

    const dates = await settingsRepo.getCampaignSaneamiento(existing.campana);
    if (patch.saneamiento1 === true && !dates.saneamiento1Fecha) {
      const err: any = new Error(
        'Debe establecer primero la fecha del 1º saneamiento en la campaña antes de marcar animales.'
      );
      err.statusCode = 400;
      throw err;
    }
    if (patch.saneamiento2 === true && !dates.saneamiento2Fecha) {
      const err: any = new Error(
        'Debe establecer primero la fecha del 2º saneamiento en la campaña antes de marcar animales.'
      );
      err.statusCode = 400;
      throw err;
    }

    const payload: Record<string, any> = {
      actualizado_en: new Date().toISOString(),
    };
    if (typeof patch.saneamiento1 === 'boolean') {
      payload.saneamiento1 = patch.saneamiento1 ? 1 : 0;
    }
    if (typeof patch.saneamiento2 === 'boolean') {
      payload.saneamiento2 = patch.saneamiento2 ? 1 : 0;
    }

    const { data, error } = await supabase
      .from('animals')
      .update(payload)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapAnimalRow(data);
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

  async swapAnimalPlazas(params: {
    animalAId: string;
    animalBId: string;
    anotacionesA: any[];
    anotacionesB: any[];
  }): Promise<{ animalA: Animal; animalB: Animal }> {
    const normalizeNotes = (notes: any[]) =>
      JSON.stringify((notes || []).map((a) => ({ ...a, texto: toUpperClean(a.texto) })));

    const { data, error } = await supabase.rpc('rpc_swap_animal_plazas', {
      p_animal_a_id: params.animalAId,
      p_animal_b_id: params.animalBId,
      p_anotaciones_a: normalizeNotes(params.anotacionesA),
      p_anotaciones_b: normalizeNotes(params.anotacionesB),
    });
    if (error) throw error;

    return {
      animalA: mapAnimalRow(data.animalA),
      animalB: mapAnimalRow(data.animalB),
    };
  },

  async reorderAnimalPlazas(params: {
    campana: string;
    deleteId?: string | null;
    updates: Array<{ id: string; plazaNumero: string; anotaciones?: any[] }>;
    insertAnimal?: Animal | null;
  }): Promise<{ shiftedCount: number; createdSlot: Animal | null }> {
    const payloadUpdates = params.updates.map((u) => ({
      id: u.id,
      plazaNumero: toUpperClean(u.plazaNumero),
      anotacionesJson:
        u.anotaciones !== undefined
          ? JSON.stringify(u.anotaciones.map((a) => ({ ...a, texto: toUpperClean(a.texto) })))
          : null,
    }));

    let insertRow: any = null;
    if (params.insertAnimal) {
      const a = params.insertAnimal;
      const ownerId = await resolveOwnerIdByName(a.campana, a.propietario);
      insertRow = {
        id: a.id,
        tipo: a.tipo,
        campana: a.campana,
        plaza_numero: toUpperClean(a.plazaNumero),
        propietario: toUpperClean(a.propietario),
        owner_id: ownerId,
        finca: toUpperClean(a.finca) || 'HINOJOS',
        identificacion1: toUpperClean(a.identificacion1),
        identificacion2: toUpperClean(a.identificacion2),
        nombre_animal: a.tipo === 'BOVINO' ? '' : toUpperClean(a.nombreAnimal),
        sexo: a.sexo || 'H',
        fecha_nacimiento: toUpperClean(a.fechaNacimiento),
        capa: normalizeCapa(a.capa),
        fecha_ultima_revision: toUpperNullable(a.fechaUltimaRevision),
        estado_presencia: a.estadoPresencia || 'PLAZA_VACANTE',
        fecha_entrada_marisma: toUpperNullable(a.fechaEntradaMarisma),
        fecha_salida_marisma: toUpperNullable(a.fechaSalidaMarisma),
        es_semental: a.esSemental ? 1 : 0,
        es_plaza_vacante: a.esPlazaVacante ? 1 : 0,
        animal_anterior_id: a.animalAnteriorId || null,
        rastra_json: a.rastra ? JSON.stringify(a.rastra) : null,
        documentos_json: JSON.stringify(a.documentos || []),
        anotaciones_json: JSON.stringify(
          (a.anotaciones || []).map((n) => ({ ...n, texto: toUpperClean(n.texto) }))
        ),
        creado_en: a.creadoEn || new Date().toISOString(),
        actualizado_en: new Date().toISOString(),
      };
    }

    const { data, error } = await supabase.rpc('rpc_reorder_animal_plazas', {
      p_campana: params.campana,
      p_delete_id: params.deleteId || null,
      p_updates: payloadUpdates,
      p_insert_animal: insertRow,
    });
    if (error) throw error;

    return {
      shiftedCount: Number(data?.shiftedCount ?? 0),
      createdSlot: data?.createdSlot ? mapAnimalRow(data.createdSlot) : null,
    };
  },

};
