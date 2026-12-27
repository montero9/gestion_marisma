import { supabase } from '../supabaseClient.js';
import type { Owner, Association } from '../../src/types/marisma.js';
import { mapOwnerRow } from '../mappers.js';
import {
  toUpperClean,
  fetchAllPages,
  resolveOwnerIdByName,
} from './helpers.js';

export const ownersRepo = {
  // 5. PROPIETARIOS / GANADEROS
  async getOwners(campana?: string): Promise<Owner[]> {
    const data = await fetchAllPages<any>((from, to) => {
      let query = supabase
        .from('owners')
        .select('*')
        .order('nombre_completo', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to);
      if (campana) query = query.eq('campana', campana);
      return query;
    });
    return data.map(mapOwnerRow);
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
      const targetOwnerId = params.includeHistoricalEntradasAndMovements
        ? params.ownerId
        : await resolveOwnerIdByName(params.campana, cleanNew);

      // 1. Animales (propietario principal, owner_id y propietarioRastra dentro de rastra_json)
      const campAnimals = await fetchAllPages<any>((from, to) =>
        supabase
          .from('animals')
          .select('id, propietario, owner_id, rastra_json')
          .eq('campana', params.campana)
          .order('id', { ascending: true })
          .range(from, to)
      );

      const animalUpdates: Array<{ id: string; payload: Record<string, any> }> = [];
      for (const row of campAnimals) {
        const payload: Record<string, any> = {};
        let dirty = false;

        if (row.owner_id === params.ownerId || toUpperClean(row.propietario) === cleanOld) {
          payload.propietario = cleanNew;
          payload.owner_id = targetOwnerId;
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
      const campStallions = await fetchAllPages<any>((from, to) =>
        supabase
          .from('stallions')
          .select('id, propietario, owner_id')
          .eq('campana', params.campana)
          .order('id', { ascending: true })
          .range(from, to)
      );

      const stallionIdsToUpdate = campStallions
        .filter((s: any) => s.owner_id === params.ownerId || toUpperClean(s.propietario) === cleanOld)
        .map((s: any) => s.id);

      for (let i = 0; i < stallionIdsToUpdate.length; i += 50) {
        const slice = stallionIdsToUpdate.slice(i, i + 50);
        const { error } = await supabase
          .from('stallions')
          .update({ propietario: cleanNew, owner_id: targetOwnerId })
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
      await ownersRepo.syncOwnerReferences({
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
      await ownersRepo.syncOwnerReferences({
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

};
