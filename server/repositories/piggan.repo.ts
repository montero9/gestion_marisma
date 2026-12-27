import { supabase } from '../supabaseClient.js';
import type {
  AnimalType,
  PigganImportMeta,
  PigganAnimalRecord,
} from '../../src/types/marisma.js';
import { fetchAllPages } from './helpers.js';

export const pigganRepo = {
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

    // Paginar de 1000 en 1000 con helper genérico fetchAllPages (A1)
    const allRows = await fetchAllPages<any>((from, to) =>
      supabase
        .from('piggan_animals')
        .select('*')
        .eq('especie', especie)
        .order('pagina_pdf', { ascending: true })
        .order('numero_fila', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );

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

    const allRows = await fetchAllPages<any>((from, to) =>
      supabase
        .from('piggan_animals')
        .select(
          'id, especie, numero_fila, pagina_pdf, identificador_principal, identificador_secundario, nombre, sexo, fecha_nacimiento, capa, propietario_dni_cif, propietario_nombre'
        )
        .eq('especie', especie)
        .order('pagina_pdf', { ascending: true })
        .order('numero_fila', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    );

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
