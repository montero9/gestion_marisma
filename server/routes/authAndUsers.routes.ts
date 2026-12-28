import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { User } from '../../src/types/marisma.js';
import {
  hashPasswordAsync,
  verifyPasswordAsync,
  DUMMY_PASSWORD_HASH,
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  generateToken,
  setAuthCookie,
  clearAuthCookie,
  requireAdmin,
  type AuthenticatedRequest,
} from '../auth.js';
import { auditLog, sendSafeError } from '../utils/routeHelpers.js';

const ALLOWED_ROLES = new Set(['ADMINISTRADOR', 'CONSULTA']);

export function registerAuthAndUsersRoutes(app: Express) {
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const ip = String(req.ip || req.socket.remoteAddress || '');

    if (typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Usuario y contraseña requeridos' });
    }

    const cleanUsername = username.trim().toLowerCase();
    if (!cleanUsername || !password) {
      return res.status(400).json({ error: 'Usuario y contraseña requeridos' });
    }
    if (cleanUsername.length > 100 || password.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: 'Formato de credenciales no válido' });
    }

    const ipKey = `ip:${ip}`;
    const ipUserKey = `ip_user:${ip}:${cleanUsername}`;
    const rateLimitKeys = [ipKey, ipUserKey];

    const retryAfterSec = await dataAdapter.getLoginBlockRemainingSeconds(rateLimitKeys);
    if (retryAfterSec > 0) {
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Demasiados intentos fallidos. Espere ${retryAfterSec} segundos antes de volver a intentar.`,
      });
    }

    const user = await dataAdapter.getUserByUsername(cleanUsername);
    const hashToCheck = user?.password_hash || DUMMY_PASSWORD_HASH;
    const isPasswordValid = await verifyPasswordAsync(password, hashToCheck);

    if (!user || !user.activo || !user.password_hash || !isPasswordValid) {
      await dataAdapter.recordFailedLoginAttempt(rateLimitKeys);
      const safeAuditUsername = username
        .trim()
        .replace(/[<>"'&]/g, '')
        .slice(0, 80) || 'Desconocido';
      await dataAdapter.recordAudit({
        usuarioNombre: safeAuditUsername,
        usuarioRol: 'CONSULTA',
        accion: 'LOGIN_FALLIDO',
        entidad: 'USUARIO',
        entidadId: safeAuditUsername,
        detalles: { motivo: 'Credenciales inválidas' },
        ip,
      });
      return res.status(401).json({ error: 'Credenciales incorrectas o usuario inactivo' });
    }

    // No limpiar la clave global ip:<ip> para impedir password spraying con una cuenta válida
    await dataAdapter.clearLoginAttempts([ipUserKey]);
    const token = generateToken({
      id: user.id,
      username: user.username,
      rol: user.rol,
      tv: Number(user.token_version ?? 1),
    });
    const settingCamp = await dataAdapter.getSetting('active_campaign');

    const authUser: User = {
      id: user.id,
      username: user.username,
      nombreCompleto: user.nombre_completo,
      rol: user.rol,
      cargo: user.cargo || '',
      email: user.email || '',
      avatarInitials: user.avatar_initials || '',
      activo: Boolean(user.activo),
      campanaActiva: user.campana_activa || settingCamp || '2025-2026',
    };

    await dataAdapter.recordAudit({
      usuarioId: user.id,
      usuarioNombre: user.nombre_completo,
      usuarioRol: user.rol,
      accion: 'INICIO_SESION',
      entidad: 'USUARIO',
      entidadId: user.id,
      ip,
    });

    setAuthCookie(res, token, req);
    res.json({ user: authUser });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error durante el inicio de sesión');
  }
});

app.post('/api/auth/logout', async (req: AuthenticatedRequest, res) => {
  try {
    if (req.user) {
      await dataAdapter.bumpUserTokenVersion(req.user.id);
      await auditLog(req, 'CIERRE_SESION', 'USUARIO', req.user.id, {});
    }
    clearAuthCookie(res, req);
    res.json({ success: true });
  } catch (error: any) {
    return sendSafeError(res, error, 'No se pudo cerrar la sesión de forma segura');
  }
});

app.get('/api/auth/me', async (req: AuthenticatedRequest, res) => {
  try {
    const user = await dataAdapter.getUserById(req.user!.id);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
    const authUser = {
      id: user.id,
      username: user.username,
      nombreCompleto: user.nombre_completo,
      rol: user.rol,
      cargo: user.cargo || '',
      email: user.email || '',
      avatarInitials: user.avatar_initials || '',
      activo: Boolean(user.activo),
      campanaActiva: user.campana_activa || '2025-2026',
    };
    res.json({
      user: authUser,
      ...authUser,
    });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error consultando la sesión activa');
  }
});

app.put('/api/users/me/active-campaign', async (req: AuthenticatedRequest, res) => {
  try {
    const { campana } = req.body || {};
    if (typeof campana !== 'string' || !campana.trim()) {
      return res.status(400).json({ error: 'Campaña no especificada' });
    }
    const cleanCampana = campana.trim();
    const user = await dataAdapter.getUserById(req.user!.id);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    user.campana_activa = cleanCampana;
    await dataAdapter.saveUser({
      id: user.id,
      username: user.username,
      nombreCompleto: user.nombre_completo,
      rol: user.rol,
      cargo: user.cargo,
      email: user.email,
      avatarInitials: user.avatar_initials,
      activo: user.activo,
      campanaActiva: cleanCampana,
    });

    res.json({ success: true, campanaActiva: cleanCampana });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error actualizando la campaña activa');
  }
});

app.post('/api/auth/change-password', async (req: AuthenticatedRequest, res) => {
  try {
    const { currentPassword, oldPassword, newPassword } = req.body || {};
    const currentPwd = currentPassword ?? oldPassword;
    const ip = String(req.ip || req.socket.remoteAddress || '');
    const pwdLimitKey = `pwd_change:${req.user!.id}:${ip}`;

    const retryAfterSec = await dataAdapter.getLoginBlockRemainingSeconds([pwdLimitKey]);
    if (retryAfterSec > 0) {
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Demasiados intentos fallidos. Espere ${retryAfterSec} segundos antes de volver a intentar.`,
      });
    }

    if (typeof currentPwd !== 'string' || !currentPwd || currentPwd.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: 'La contraseña actual no es válida' });
    }
    if (
      typeof newPassword !== 'string' ||
      newPassword.length < MIN_PASSWORD_LENGTH ||
      newPassword.length > MAX_PASSWORD_LENGTH
    ) {
      return res.status(400).json({
        error: `La nueva contraseña debe tener entre ${MIN_PASSWORD_LENGTH} y ${MAX_PASSWORD_LENGTH} caracteres`,
      });
    }

    const user = await dataAdapter.getUserById(req.user!.id);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    if (!user.password_hash || !(await verifyPasswordAsync(currentPwd, user.password_hash))) {
      await dataAdapter.recordFailedLoginAttempt([pwdLimitKey]);
      await auditLog(req, 'CAMBIO_PASSWORD_FALLIDO', 'USUARIO', user.id, {
        motivo: 'Contraseña actual incorrecta',
      });
      return res.status(400).json({ error: 'La contraseña actual no es correcta' });
    }

    await dataAdapter.clearLoginAttempts([pwdLimitKey]);
    const newHash = await hashPasswordAsync(newPassword);
    const nextVersion = Number(user.token_version ?? 1) + 1;
    await dataAdapter.saveUser({
      id: user.id,
      username: user.username,
      nombreCompleto: user.nombre_completo,
      rol: user.rol,
      cargo: user.cargo,
      email: user.email,
      avatarInitials: user.avatar_initials,
      activo: user.activo,
      passwordHash: newHash,
      campanaActiva: user.campana_activa,
      tokenVersion: nextVersion,
    });

    const freshToken = generateToken({
      id: user.id,
      username: user.username,
      rol: user.rol,
      tv: nextVersion,
    });

    await auditLog(req, 'MODIFICACION', 'USUARIO', user.id, { accion: 'Cambio de contraseña' });
    setAuthCookie(res, freshToken, req);
    res.json({ success: true, message: 'Contraseña actualizada correctamente' });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error actualizando la contraseña');
  }
});

// ==========================================
// 9. GESTIÓN DE USUARIOS (ADMIN)
// ==========================================
app.get('/api/users', requireAdmin, async (_req, res) => {
  try {
    const users = await dataAdapter.getUsers();
    res.json(users);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error obteniendo la lista de usuarios');
  }
});

app.post('/api/users', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { id, username, nombreCompleto, rol, cargo, email, avatarInitials, activo, password } = req.body || {};

    if (typeof username !== 'string' || !username.trim()) {
      return res.status(400).json({ error: 'El nombre de usuario es obligatorio' });
    }
    if (typeof nombreCompleto !== 'string' || !nombreCompleto.trim()) {
      return res.status(400).json({ error: 'El nombre completo es obligatorio' });
    }
    if (rol !== undefined && !ALLOWED_ROLES.has(String(rol))) {
      return res.status(400).json({ error: 'Rol de usuario no válido. Use ADMINISTRADOR o CONSULTA.' });
    }

    const nextRol: 'ADMINISTRADOR' | 'CONSULTA' = rol === 'ADMINISTRADOR' ? 'ADMINISTRADOR' : 'CONSULTA';

    // Protección: Garantizar que siempre exista al menos un Administrador activo en el sistema
    if (id) {
      const allUsers = await dataAdapter.getUsers();
      const existingUser = allUsers.find((u) => u.id === id);
      if (existingUser && existingUser.rol === 'ADMINISTRADOR') {
        const isDemotingOrDeactivating = nextRol !== 'ADMINISTRADOR' || activo === false;
        if (isDemotingOrDeactivating) {
          const otherActiveAdmins = allUsers.filter(
            (u) => u.id !== id && u.rol === 'ADMINISTRADOR' && Boolean(u.activo)
          );
          if (otherActiveAdmins.length === 0) {
            return res.status(400).json({
              error: 'Operación denegada: Debe existir al menos un usuario con rol de Administrador activo en el sistema para evitar el bloqueo de la aplicación.',
            });
          }
        }
      }
    }

    const existingDbUser = id ? await dataAdapter.getUserById(id) : null;
    if (!existingDbUser && (typeof password !== 'string' || !password)) {
      return res.status(400).json({ error: 'La contraseña inicial es obligatoria para nuevos usuarios' });
    }

    const hasNewPassword = password !== undefined && password !== '';
    if (
      hasNewPassword &&
      (typeof password !== 'string' ||
        password.length < MIN_PASSWORD_LENGTH ||
        password.length > MAX_PASSWORD_LENGTH)
    ) {
      return res.status(400).json({
        error: `La contraseña debe tener entre ${MIN_PASSWORD_LENGTH} y ${MAX_PASSWORD_LENGTH} caracteres`,
      });
    }

    const shouldBumpTokenVersion = Boolean(
      existingDbUser &&
      (hasNewPassword ||
        (activo === false && Boolean(existingDbUser.activo)) ||
        nextRol !== existingDbUser.rol)
    );

    const userId = id || `usr-${Date.now()}`;
    const userToSave: any = {
      id: userId,
      username: username.trim().toLowerCase(),
      nombreCompleto: nombreCompleto.trim(),
      rol: nextRol,
      cargo: typeof cargo === 'string' ? cargo : '',
      email: typeof email === 'string' ? email : '',
      avatarInitials: typeof avatarInitials === 'string' ? avatarInitials : '',
      activo: activo !== false ? 1 : 0,
      campanaActiva: existingDbUser?.campana_activa || '2025-2026',
    };
    if (shouldBumpTokenVersion) {
      userToSave.tokenVersion = Number(existingDbUser.token_version ?? 1) + 1;
    } else if (existingDbUser) {
      userToSave.tokenVersion = Number(existingDbUser.token_version ?? 1);
    }
    if (hasNewPassword) {
      userToSave.passwordHash = await hashPasswordAsync(password);
    }
    const saved = await dataAdapter.saveUser(userToSave);
    await auditLog(req, 'CREAR_EDITAR_USUARIO', 'USUARIO', saved.id, { username: saved.username, rol: saved.rol });
    if (shouldBumpTokenVersion && req.user?.id === saved.id && activo !== false) {
      const freshToken = generateToken({
        id: saved.id,
        username: saved.username,
        rol: saved.rol,
        tv: userToSave.tokenVersion,
      });
      setAuthCookie(res, freshToken, req);
      return res.status(201).json(saved);
    }
    res.status(201).json(saved);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error guardando el usuario');
  }
});

app.delete('/api/users/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const allUsers = await dataAdapter.getUsers();
    const userToDelete = allUsers.find((u) => u.id === req.params.id);
    if (userToDelete && userToDelete.rol === 'ADMINISTRADOR') {
      const otherActiveAdmins = allUsers.filter(
        (u) => u.id !== req.params.id && u.rol === 'ADMINISTRADOR' && Boolean(u.activo)
      );
      if (otherActiveAdmins.length === 0) {
        return res.status(400).json({
          error: 'Operación denegada: No se puede eliminar al único usuario con rol de Administrador activo del sistema.',
        });
      }
    }

    await dataAdapter.deleteUser(req.params.id);
    await auditLog(req, 'ELIMINAR_USUARIO', 'USUARIO', req.params.id, {});
    res.json({ success: true, id: req.params.id });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error eliminando el usuario');
  }
});

// ==========================================
// 10. AUDITORÍA
// ==========================================
app.get('/api/audit-logs', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const requested = parseInt((req.query.limit as string) || '30', 10);
    const limit = Number.isFinite(requested) ? Math.min(Math.max(1, requested), 30) : 30;
    const logs = await dataAdapter.getAuditLogs(limit);
    res.json({ logs, total: logs.length });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error consultando el registro de auditoría');
  }
});

}
