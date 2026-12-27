import fs from 'node:fs';
import path from 'node:path';
import { supabase } from '../supabaseClient.js';
import type { EntradaRemesa, EstadoRemesa } from '../../src/types/marisma.js';
import {
  mapEntradaRemesaRow,
  mapEntradaPersonaRow,
  mapEntradaAnimalRow,
} from '../mappers.js';
import { escapeLikePattern, toUpperClean, toUpperNullable, fetchAllPages } from './helpers.js';
import { animalsRepo } from './animals.repo.js';
import { storageRepo } from './storage.repo.js';

export const entradasRepo = {
  // 11. MÓDULO ENTRADAS (COMUNICACIONES MARISMA DE HINOJOS - DOÑANA)
  async getEntradasRemesas(campana?: string): Promise<EntradaRemesa[]> {
    const remesasData = await fetchAllPages<any>((from, to) => {
      let query = supabase
        .from('entradas_remesas')
        .select('*')
        .order('creado_en', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to);
      if (campana) {
        query = query.eq('campana', campana);
      }
      return query;
    });
    if (remesasData.length === 0) return [];

    const remesaIds = remesasData.map((r: any) => r.id);
    const personasData: any[] = [];
    const animalesData: any[] = [];

    // Trocear remesaIds en bloques de 100 y paginar con fetchAllPages (A1)
    for (let i = 0; i < remesaIds.length; i += 100) {
      const chunkIds = remesaIds.slice(i, i + 100);
      const [chunkPersonas, chunkAnimales] = await Promise.all([
        fetchAllPages<any>((from, to) =>
          supabase
            .from('entradas_personas')
            .select('*')
            .in('remesa_id', chunkIds)
            .order('orden_fila', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to)
        ),
        fetchAllPages<any>((from, to) =>
          supabase
            .from('entradas_animales')
            .select('*')
            .in('remesa_id', chunkIds)
            .order('id', { ascending: true })
            .range(from, to)
        ),
      ]);
      personasData.push(...chunkPersonas);
      animalesData.push(...chunkAnimales);
    }

    const mappedAnimales = animalesData.map(mapEntradaAnimalRow);
    const mappedPersonas = personasData.map((p: any) => {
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
      await storageRepo.deleteDocument(filename);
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
        const animal = await animalsRepo.getAnimalById(targetAnimalId);
        if (animal && Array.isArray(animal.documentos)) {
          const filtered = animal.documentos.filter(
            (d: any) => d.id !== guiaDocumentoId && d.url !== guiaArchivoUrl
          );
          if (filtered.length !== animal.documentos.length) {
            animal.documentos = filtered;
            await animalsRepo.saveAnimal(animal);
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
    const existing = await entradasRepo.getEntradaRemesaById(remesa.id);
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
        await entradasRepo.cleanupGuiaArchivo({
          guiaArchivoUrl: prev.guia_archivo_url,
          guiaDocumentoId: prev.guia_documento_id,
          animalId: prev.animal_id,
          excludeRemesaId: remesa.id,
        });
      }
    }

    return (await entradasRepo.getEntradaRemesaById(remesa.id)) || remesa;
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
            await storageRepo.deleteDocument(odsFilename);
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
          await entradasRepo.cleanupGuiaArchivo({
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
    const animal = await animalsRepo.getAnimalById(animalId);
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

};
