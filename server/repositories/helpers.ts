import path from 'node:path';
import { supabase } from '../supabaseClient.js';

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

/**
 * Helper genérico (A1) para leer todas las filas de Supabase/PostgREST paginando
 * de 1000 en 1000, evitando el truncado silencioso cuando se supera el límite por defecto.
 */
async function fetchAllPages<T = any>(
  buildQuery: (from: number, to: number) => any,
  pageSize = 1000
): Promise<T[]> {
  const allRows: T[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await buildQuery(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return allRows;
}

async function upsertInBatches(
  table: string,
  rows: any[],
  options: { onConflict?: string; chunkSize?: number } = {}
): Promise<void> {
  if (!rows || rows.length === 0) return;
  const chunkSize = options.chunkSize ?? 100;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const slice = rows.slice(i, i + chunkSize);
    const { error } = options.onConflict
      ? await supabase.from(table).upsert(slice, { onConflict: options.onConflict })
      : await supabase.from(table).upsert(slice);
    if (error) throw error;
  }
}

async function resolveOwnerIdByName(campana: string, ownerName: string): Promise<string | null> {
  const cleanName = toUpperClean(ownerName);
  if (!campana || !cleanName) return null;

  const { data, error } = await supabase
    .from('owners')
    .select('id, nombre_completo')
    .eq('campana', campana);
  if (error || !data) return null;

  const found = data.find((o: any) => toUpperClean(o.nombre_completo) === cleanName);
  return found?.id || null;
}

export {
  escapeLikePattern,
  toUpperClean,
  toUpperNullable,
  normalizeCapa,
  extractStorageFilename,
  fetchAllPages,
  upsertInBatches,
  resolveOwnerIdByName,
};
