import cors from 'cors';
import type express from 'express';
import { dataAdapter } from '../dataAdapter.js';
import { getR2EndpointOrigin } from '../r2Client.js';
import { clearAuthCookie, requireAuth, type AuthenticatedRequest } from '../auth.js';
import { isProductionEnv, sendSafeError } from '../utils/routeHelpers.js';

const configuredOrigins = new Set(
  (process.env.CORS_ORIGIN || '').split(',').map((origin) => origin.trim()).filter(Boolean)
);
export const CANONICAL_PUBLIC_ORIGIN = (process.env.PUBLIC_ORIGIN || 'https://gestion-marisma.vercel.app')
  .trim()
  .replace(/\/+$/, '');
export const allowedOrigins = new Set<string>([
  ...configuredOrigins,
  'https://gestion-marisma.vercel.app',
  ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL.trim()}`] : []),
]);

export function securityHeadersMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const isProd = isProductionEnv();
  // En Vercel / Cloudflare el proxy maneja HTTPS en el Edge. Evitar llamar a req.secure directamente.
  // Redirigir siempre hacia el origen canónico (no confiar en req.headers.host sin validar).
  const proto = req.headers['x-forwarded-proto'];
  if (isProd && proto === 'http') {
    const safePath = typeof req.url === 'string' && req.url.startsWith('/') && !req.url.startsWith('//')
      ? req.url
      : '/';
    return res.redirect(301, `${CANONICAL_PUBLIC_ORIGIN}${safePath}`);
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (isProd) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  const r2Origin = getR2EndpointOrigin();
  const safeR2Origin =
    r2Origin && !r2Origin.includes('*')
      ? r2Origin
      : 'https://3da1ce06b8e33c3d3615db4ac35fd27d.r2.cloudflarestorage.com';

  if (isProd) {
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: ${safeR2Origin}; font-src 'self' data:; worker-src 'self' blob:; frame-src 'self' blob: ${safeR2Origin}; object-src 'self' blob: ${safeR2Origin}; connect-src 'self' ${safeR2Origin}; base-uri 'self'; form-action 'self'; frame-ancestors 'self'`
    );
  } else {
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: ${safeR2Origin}; font-src 'self' data:; worker-src 'self' blob:; frame-src 'self' blob: data: http://localhost:* http://127.0.0.1:* ${safeR2Origin}; object-src 'self' blob: data: ${safeR2Origin}; frame-ancestors 'self' http://localhost:* http://127.0.0.1:*; connect-src 'self' http://localhost:* http://127.0.0.1:* ${safeR2Origin} ws: wss:; base-uri 'self'; form-action 'self'`
    );
  }

  next();
}

export const corsMiddleware = cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    const isLocalDevelopment = process.env.NODE_ENV !== 'production' &&
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

    if (isLocalDevelopment || allowedOrigins.has(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Acceso no permitido por política de CORS'));
  },
  credentials: true,
});

// 4. Middlewares de Seguridad CSRF, Autenticación y Autorización
function extractRequestOrigin(req: express.Request): string | null {
  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader.trim()) {
    try {
      return new URL(originHeader.trim()).origin;
    } catch {
      return 'INVALID';
    }
  }
  const refererHeader = req.headers.referer;
  if (typeof refererHeader === 'string' && refererHeader.trim()) {
    try {
      return new URL(refererHeader.trim()).origin;
    } catch {
      return 'INVALID';
    }
  }
  return null;
}

function isAllowedCsrfOrigin(origin: string, req: express.Request): boolean {
  if (origin === 'INVALID') return false;
  if (allowedOrigins.has(origin) || origin === CANONICAL_PUBLIC_ORIGIN) return true;

  const isLocalDev =
    process.env.NODE_ENV !== 'production' &&
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  if (isLocalDev) return true;

  try {
    const parsed = new URL(origin);
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const requestHost = forwardedHost || String(req.headers.host || '').trim();
    if (requestHost && parsed.host.toLowerCase() === requestHost.toLowerCase()) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function requireSameOriginCsrf(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  if (req.headers['sec-fetch-site'] === 'cross-site') {
    return res.status(403).json({
      error: 'Solicitud bloqueada por protección CSRF (origen cruzado no permitido)',
    });
  }

  const origin = extractRequestOrigin(req);
  if (origin && !isAllowedCsrfOrigin(origin, req)) {
    return res.status(403).json({
      error: 'Solicitud bloqueada por protección CSRF (origen no permitido)',
    });
  }

  next();
}

export function requireActiveAuth(req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) {
  requireAuth(req, res, async () => {
    try {
      const user = await dataAdapter.getUserById(req.user!.id);
      if (!user || !user.activo) {
        clearAuthCookie(res, req);
        return res.status(401).json({ error: 'La cuenta no está activa' });
      }
      const dbTokenVersion = Number(user.token_version ?? 1);
      const jwtTokenVersion = typeof req.user!.tv === 'number' ? req.user!.tv : 0;
      if (jwtTokenVersion !== dbTokenVersion) {
        clearAuthCookie(res, req);
        return res.status(401).json({ error: 'La sesión ha sido cerrada o revocada. Inicie sesión de nuevo.' });
      }
      req.user = { id: user.id, username: user.username, rol: user.rol, tv: dbTokenVersion };
      next();
    } catch (err: any) {
      return sendSafeError(res, err, 'Error validando sesión');
    }
  });
}


export function apiAuthGateMiddleware(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  if (req.path === '/health' || req.path === '/auth/login') return next();
  requireActiveAuth(req, res, () => {
    const readOnlyMethod = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    const ownAccountWrite =
      (req.method === 'POST' && req.path === '/auth/logout') ||
      (req.method === 'PUT' && req.path === '/users/me/active-campaign') ||
      (req.method === 'POST' && req.path === '/auth/change-password');

    if (!readOnlyMethod && !ownAccountWrite && req.user!.rol !== 'ADMINISTRADOR') {
      return res.status(403).json({ error: 'Permisos insuficientes: esta operación requiere rol Administrador' });
    }
    next();
  });
}
