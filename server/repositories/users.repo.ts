import { supabase } from '../supabaseClient.js';
import type { User } from '../../src/types/marisma.js';
import { mapUserRow } from '../mappers.js';

export const usersRepo = {
  // 1. USUARIOS
  async getUsers(): Promise<User[]> {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .order('nombre_completo', { ascending: true });
    if (error) throw error;
    return (data || []).map(mapUserRow);
  },

  async getUserById(id: string): Promise<any | null> {
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data || null;
  },

  async getUserByUsername(username: string): Promise<any | null> {
    const clean = username.trim().toLowerCase();
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('username', clean)
      .maybeSingle();
    if (error) throw error;
    return data || null;
  },

  async saveUser(user: {
    id: string;
    username: string;
    nombreCompleto: string;
    rol: string;
    cargo?: string;
    email?: string;
    avatarInitials?: string;
    activo: number | boolean;
    passwordHash?: string;
    campanaActiva?: string;
    tokenVersion?: number;
  }) {
    const row: any = {
      id: user.id,
      username: user.username,
      nombre_completo: user.nombreCompleto,
      rol: user.rol,
      cargo: user.cargo || '',
      email: user.email || '',
      avatar_initials: user.avatarInitials || '',
      activo: user.activo ? 1 : 0,
      campana_activa: user.campanaActiva || '2025-2026',
    };
    if (user.passwordHash) {
      row.password_hash = user.passwordHash;
    }
    if (typeof user.tokenVersion === 'number') {
      row.token_version = user.tokenVersion;
    }
    const { data, error } = await supabase.from('users').upsert(row).select().single();
    if (error) throw error;
    return mapUserRow(data);
  },

  async bumpUserTokenVersion(userId: string): Promise<number> {
    const existing = await usersRepo.getUserById(userId);
    const nextVersion = Number(existing?.token_version ?? 1) + 1;
    const { error } = await supabase
      .from('users')
      .update({ token_version: nextVersion })
      .eq('id', userId);
    if (error) throw error;
    return nextVersion;
  },

  async getLoginBlockRemainingSeconds(keys: string[]): Promise<number> {
    const cleanKeys = Array.from(new Set(keys.filter(Boolean)));
    if (cleanKeys.length === 0) return 0;

    const { data, error } = await supabase
      .from('login_attempts')
      .select('attempt_key, blocked_until')
      .in('attempt_key', cleanKeys);
    if (error) {
      console.warn('[LoginLimit] Error consultando login_attempts:', error.message);
      return 0;
    }

    const now = Date.now();
    let maxRemainingSec = 0;
    for (const row of data || []) {
      if (row.blocked_until) {
        const blockedMs = new Date(row.blocked_until).getTime();
        if (blockedMs > now) {
          const remaining = Math.ceil((blockedMs - now) / 1000);
          if (remaining > maxRemainingSec) maxRemainingSec = remaining;
        }
      }
    }
    return maxRemainingSec;
  },

  async recordFailedLoginAttempt(
    keys: string[],
    maxFailedAttempts = 5,
    windowMs = 15 * 60 * 1000,
    blockDurationMs = 5 * 60 * 1000
  ): Promise<void> {
    const cleanKeys = Array.from(new Set(keys.filter(Boolean)));
    if (cleanKeys.length === 0) return;

    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    for (const attemptKey of cleanKeys) {
      try {
        // Intentar incremento atómico vía RPC SQL (si está desplegada en Supabase)
        const { error: rpcError } = await supabase.rpc('rpc_record_failed_login', {
          p_attempt_key: attemptKey,
          p_max_attempts: maxFailedAttempts,
          p_window_seconds: Math.round(windowMs / 1000),
          p_block_seconds: Math.round(blockDurationMs / 1000),
        });
        if (!rpcError) continue;

        const errCode = (rpcError as any)?.code || '';
        const errMsg = String(rpcError.message || '');
        const rpcMissing =
          errCode === 'PGRST202' ||
          errCode === '42883' ||
          /could not find the function|does not exist/i.test(errMsg);

        if (!rpcMissing) {
          console.warn('[LoginLimit] Error en rpc_record_failed_login:', errMsg);
          continue;
        }

        // Fallback compatible mientras la RPC opcional no exista en la BD
        const { data: existing } = await supabase
          .from('login_attempts')
          .select('failed_count, window_start')
          .eq('attempt_key', attemptKey)
          .maybeSingle();

        const windowStartMs = existing?.window_start ? new Date(existing.window_start).getTime() : 0;
        const isExpiredWindow = !existing || now - windowStartMs > windowMs;
        const nextCount = isExpiredWindow ? 1 : Number(existing.failed_count || 0) + 1;
        const nextWindowStart = isExpiredWindow ? nowIso : existing.window_start;
        const blockedUntil =
          nextCount >= maxFailedAttempts ? new Date(now + blockDurationMs).toISOString() : null;

        await supabase.from('login_attempts').upsert({
          attempt_key: attemptKey,
          failed_count: nextCount,
          window_start: nextWindowStart,
          blocked_until: blockedUntil,
          updated_at: nowIso,
        });
      } catch (err: any) {
        console.warn('[LoginLimit] Error registrando intento fallido:', err?.message);
      }
    }
  },

  async clearLoginAttempts(keys: string[]): Promise<void> {
    const cleanKeys = Array.from(new Set(keys.filter(Boolean)));
    if (cleanKeys.length > 0) {
      try {
        await supabase.from('login_attempts').delete().in('attempt_key', cleanKeys);
      } catch (err: any) {
        console.warn('[LoginLimit] Error limpiando intentos:', err?.message);
      }
    }

    // Limpieza oportunista de registros caducados (>24h)
    try {
      const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      await supabase.from('login_attempts').delete().lt('updated_at', cutoffIso);
    } catch {}
  },

  async deleteUser(id: string) {
    const { error } = await supabase.from('users').delete().eq('id', id);
    if (error) throw error;
    return true;
  },

};
