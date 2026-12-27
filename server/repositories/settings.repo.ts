import { supabase } from '../supabaseClient.js';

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

  async saveCampaign(nombre: string, activa = 0) {
    const { error } = await supabase.from('campaigns').upsert({
      nombre,
      activa,
      creado_en: new Date().toISOString(),
    });
    if (error) throw error;
  },

};
