import { supabase } from '../supabaseClient.js';
import type { Movement } from '../../src/types/marisma.js';
import { mapMovementRow } from '../mappers.js';
import { toUpperClean, fetchAllPages } from './helpers.js';

export const movementsRepo = {
  // 8. MOVIMIENTOS
  async getMovements(campana?: string): Promise<Movement[]> {
    const data = await fetchAllPages<any>((from, to) => {
      let query = supabase
        .from('movements')
        .select('*')
        .order('fecha', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to);
      if (campana) query = query.eq('campana', campana);
      return query;
    });
    return data.map(mapMovementRow);
  },

  async createMovement(movement: Movement): Promise<Movement> {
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
    const { data, error } = await supabase.from('movements').insert(row).select().single();
    if (error) throw error;
    return mapMovementRow(data);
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

};
