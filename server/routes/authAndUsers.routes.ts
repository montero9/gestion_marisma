import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { User } from '../../src/types/marisma.js';
import {
  hashPassword,
  verifyPassword,
  generateToken,
  setAuthCookie,
  clearAuthCookie,
  requireAdmin,
  type AuthenticatedRequest,
} from '../auth.js';
import { auditLog } from '../utils/routeHelpers.js';

export function registerAuthAndUsersRoutes(app: Express) {
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const ip = String(req.ip || req.socket.remoteAddress || '');
    const cleanUsername = String(username || '').trim().toLowerCase();
    const rateLimitKeys = [`ip:${ip}`, ...(cleanUsername ? [`user:${cleanUsername}`] : [])];

    const retryAfterSec = await dataAdapter.getLoginBlockRemainingSeconds(rateLimitKeys);
    if (retryAfterSec > 0) {
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Demasiados intentos fallidos. Espere ${retryAfterSec} segundos antes de volver a intentar.`,
      });
    }

    if (!cleanUsername || !password) {
      return res.status(400).json({ error: 'Usuario y contraseña requeridos' });
    }

    const user = await dataAdapter.getUserByUsername(cleanUsername);
    if (!user || !user.activo || !user.password_hash || !verifyPassword(password, user.password_hash)) {
      await dataAdapter.recordFailedLoginAttempt(rateLimitKeys);
      const safeAuditUsername = String(username || '')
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

    await dataAdapter.clearLoginAttempts(rateLimitKeys);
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
    console.error('Error en /api/auth/login:', error);
    res.status(500).json({ error: 'Error durante el inicio de sesión' });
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
    console.error('Error en /api/auth/logout:', error);
    res.status(500).json({ error: 'No se pudo cerrar la sesión de forma segura' });
  }
});

app.post('/api/auth/switch-user', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { targetUserId } = req.body;
    if (!targetUserId) return res.status(400).json({ error: 'targetUserId es requerido' });

    const targetUser = await dataAdapter.getUserById(targetUserId);
    if (!targetUser || !targetUser.activo) {
      return res.status(404).json({ error: 'Usuario destino no disponible o inactivo' });
    }

    const token = generateToken({
      id: targetUser.id,
      username: targetUser.username,
      rol: targetUser.rol,
      tv: Number(targetUser.token_version ?? 1),
    });
    const settingCamp = await dataAdapter.getSetting('active_campaign');

    const authUser: User = {
      id: targetUser.id,
      username: targetUser.username,
      nombreCompleto: targetUser.nombre_completo,
      rol: targetUser.rol,
      cargo: targetUser.cargo || '',
      email: targetUser.email || '',
      avatarInitials: targetUser.avatar_initials || '',
      activo: Boolean(targetUser.activo),
      campanaActiva: targetUser.campana_activa || settingCamp || '2025-2026',
    };

    await auditLog(req, 'CAMBIO_USUARIO', 'USUARIO', targetUser.id, { aUsuario: targetUser.username });
    setAuthCookie(res, token, req);
    res.json({ user: authUser });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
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
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/users/me/active-campaign', async (req: AuthenticatedRequest, res) => {
  try {
    const { campana } = req.body;
    if (!campana) return res.status(400).json({ error: 'Campaña no especificada' });
    const user = await dataAdapter.getUserById(req.user!.id);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    user.campana_activa = campana;
    await dataAdapter.saveUser({
      id: user.id,
      username: user.username,
      nombreCompleto: user.nombre_completo,
      rol: user.rol,
      cargo: user.cargo,
      email: user.email,
      avatarInitials: user.avatar_initials,
      activo: user.activo,
      campanaActiva: campana,
    });

    res.json({ success: true, campanaActiva: campana });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/auth/change-password', async (req: AuthenticatedRequest, res) => {
  try {
    const { currentPassword, oldPassword, newPassword } = req.body;
    const currentPwd = currentPassword ?? oldPassword;
    if (!newPassword || newPassword.length < 12) {
      return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 12 caracteres' });
    }

    const user = await dataAdapter.getUserById(req.user!.id);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    if (user.password_hash && !verifyPassword(currentPwd, user.password_hash)) {
      return res.status(400).json({ error: 'La contraseña actual no es correcta' });
    }

    const newHash = hashPassword(newPassword);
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
    res.status(500).json({ error: error.message });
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
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { id, username, nombreCompleto, rol, cargo, email, avatarInitials, activo, password } = req.body;

    // Protección: Garantizar que siempre exista al menos un Administrador activo en el sistema
    if (id) {
      const allUsers = await dataAdapter.getUsers();
      const existingUser = allUsers.find((u) => u.id === id);
      if (existingUser && existingUser.rol === 'ADMINISTRADOR') {
        const isDemotingOrDeactivating = rol !== 'ADMINISTRADOR' || activo === false;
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
    const shouldBumpTokenVersion = Boolean(
      existingDbUser &&
      (Boolean(password) ||
        (activo === false && Boolean(existingDbUser.activo)) ||
        (rol && rol !== existingDbUser.rol))
    );

    const userId = id || `usr-${Date.now()}`;
    const userToSave: any = {
      id: userId,
      username: username.trim().toLowerCase(),
      nombreCompleto,
      rol: rol || 'CONSULTA',
      cargo: cargo || '',
      email: email || '',
      avatarInitials: avatarInitials || '',
      activo: activo !== false ? 1 : 0,
      campanaActiva: existingDbUser?.campana_activa || '2025-2026',
    };
    if (shouldBumpTokenVersion) {
      userToSave.tokenVersion = Number(existingDbUser.token_version ?? 1) + 1;
    } else if (existingDbUser) {
      userToSave.tokenVersion = Number(existingDbUser.token_version ?? 1);
    }
    if (password) {
      if (typeof password !== 'string' || password.length < 12) {
        return res.status(400).json({ error: 'La contraseña debe tener al menos 12 caracteres' });
      }
      userToSave.passwordHash = hashPassword(password);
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
    res.status(500).json({ error: error.message });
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
    res.status(500).json({ error: error.message });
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
    res.status(500).json({ error: error.message });
  }
});

}
