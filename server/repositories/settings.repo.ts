import { supabase } from '../supabaseClient.js';
import type { CampaignSaneamientoDates, CampaignSaneamientosMap } from '../../src/types/marisma.js';

function normalizeSaneamientoDate(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string') {
    const err: any = new Error('La fecha de saneamiento debe ser una cadena en formato YYYY-MM-DD.');
    err.statusCode = 400;
    throw err;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!isoMatch) {
    const err: any = new Error('Formato de fecha inválido. Use YYYY-MM-DD.');
    err.statusCode = 400;
    throw err;
  }
  const year = Number(isoMatch[1]);
  const month = Number(isoMatch[2]);
  const day = Number(isoMatch[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(check.getTime()) ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    const err: any = new Error('La fecha de saneamiento no es una fecha válida del calendario.');
    err.statusCode = 400;
    throw err;
  }
  return trimmed;
}

export const settingsRepo = {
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

  async getCampaignSaneamientos(): Promise<CampaignSaneamientosMap> {
    const { data, error } = await supabase
      .from('campaigns')
      .select('nombre, saneamiento1_fecha, saneamiento2_fecha');
    if (error) throw error;
    const map: CampaignSaneamientosMap = {};
    for (const row of data || []) {
      map[row.nombre] = {
        saneamiento1Fecha: row.saneamiento1_fecha || null,
        saneamiento2Fecha: row.saneamiento2_fecha || null,
      };
    }
    return map;
  },

  async getCampaignSaneamiento(campana: string): Promise<CampaignSaneamientoDates> {
    const { data, error } = await supabase
      .from('campaigns')
      .select('saneamiento1_fecha, saneamiento2_fecha')
      .eq('nombre', campana)
      .maybeSingle();
    if (error) throw error;
    return {
      saneamiento1Fecha: data?.saneamiento1_fecha || null,
      saneamiento2Fecha: data?.saneamiento2_fecha || null,
    };
  },

  async updateCampaignSaneamientos(
    campana: string,
    dates: { saneamiento1Fecha?: string | null; saneamiento2Fecha?: string | null },
    options?: { clearMarked?: boolean }
  ): Promise<CampaignSaneamientoDates & { clearedCount1: number; clearedCount2: number }> {
    const cleanCampana = String(campana || '').trim();
    if (!cleanCampana) {
      const err: any = new Error('El nombre de la campaña es obligatorio.');
      err.statusCode = 400;
      throw err;
    }

    const { data: existing, error: existingErr } = await supabase
      .from('campaigns')
      .select('nombre, saneamiento1_fecha, saneamiento2_fecha')
      .eq('nombre', cleanCampana)
      .maybeSingle();
    if (existingErr) throw existingErr;
    if (!existing) {
      const err: any = new Error(`La campaña "${cleanCampana}" no existe.`);
      err.statusCode = 404;
      throw err;
    }

    const nextS1 =
      dates.saneamiento1Fecha !== undefined
        ? normalizeSaneamientoDate(dates.saneamiento1Fecha)
        : existing.saneamiento1_fecha || null;
    const nextS2 =
      dates.saneamiento2Fecha !== undefined
        ? normalizeSaneamientoDate(dates.saneamiento2Fecha)
        : existing.saneamiento2_fecha || null;

    const countMarked = async (column: 'saneamiento1' | 'saneamiento2') => {
      const [animalsCountRes, stallionsCountRes] = await Promise.all([
        supabase
          .from('animals')
          .select('*', { count: 'exact', head: true })
          .eq('campana', cleanCampana)
          .eq('tipo', 'BOVINO')
          .eq('es_plaza_vacante', 0)
          .eq(column, 1),
        supabase
          .from('stallions')
          .select('*', { count: 'exact', head: true })
          .eq('campana', cleanCampana)
          .eq('tipo', 'BOVINO')
          .eq(column, 1),
      ]);
      if (animalsCountRes.error) throw animalsCountRes.error;
      if (stallionsCountRes.error) throw stallionsCountRes.error;
      return (animalsCountRes.count ?? 0) + (stallionsCountRes.count ?? 0);
    };

    const clearingS1 = nextS1 === null && Boolean(existing.saneamiento1_fecha);
    const clearingS2 = nextS2 === null && Boolean(existing.saneamiento2_fecha);
    const markedS1 = clearingS1 ? await countMarked('saneamiento1') : 0;
    const markedS2 = clearingS2 ? await countMarked('saneamiento2') : 0;

    if (!options?.clearMarked && (markedS1 > 0 || markedS2 > 0)) {
      const parts: string[] = [];
      if (markedS1 > 0) parts.push(`${markedS1} en el 1º saneamiento`);
      if (markedS2 > 0) parts.push(`${markedS2} en el 2º saneamiento`);
      const err: any = new Error(
        `Hay registros bovinos marcados (${parts.join(' y ')}) en la campaña ${cleanCampana}. Para dejar la fecha en blanco, debe confirmar que se desmarcarán todos.`
      );
      err.statusCode = 409;
      throw err;
    }

    const nowIso = new Date().toISOString();
    const clearColumn = async (column: 'saneamiento1' | 'saneamiento2') => {
      const [animalsUpdateRes, stallionsUpdateRes] = await Promise.all([
        supabase
          .from('animals')
          .update({ [column]: 0, actualizado_en: nowIso })
          .eq('campana', cleanCampana)
          .eq('tipo', 'BOVINO')
          .eq(column, 1),
        supabase
          .from('stallions')
          .update({ [column]: 0 })
          .eq('campana', cleanCampana)
          .eq('tipo', 'BOVINO')
          .eq(column, 1),
      ]);
      if (animalsUpdateRes.error) throw animalsUpdateRes.error;
      if (stallionsUpdateRes.error) throw stallionsUpdateRes.error;
    };

    if (clearingS1 && markedS1 > 0) {
      await clearColumn('saneamiento1');
    }
    if (clearingS2 && markedS2 > 0) {
      await clearColumn('saneamiento2');
    }

    const { data, error } = await supabase
      .from('campaigns')
      .update({
        saneamiento1_fecha: nextS1,
        saneamiento2_fecha: nextS2,
      })
      .eq('nombre', cleanCampana)
      .select('saneamiento1_fecha, saneamiento2_fecha')
      .single();
    if (error) throw error;

    return {
      saneamiento1Fecha: data.saneamiento1_fecha || null,
      saneamiento2Fecha: data.saneamiento2_fecha || null,
      clearedCount1: clearingS1 ? markedS1 : 0,
      clearedCount2: clearingS2 ? markedS2 : 0,
    };
  },

  async saveCampaign(nombre: string, activa = 0) {
    const { error } = await supabase.from('campaigns').upsert({
      nombre,
      activa,
      creado_en: new Date().toISOString(),
    });
    if (error) throw error;
  },

};
