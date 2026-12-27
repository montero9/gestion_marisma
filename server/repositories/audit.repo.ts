import { supabase } from '../supabaseClient.js';
import type { AuditLog } from '../../src/types/marisma.js';
import { mapAuditLogRow } from '../mappers.js';

export const auditRepo = {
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

};
