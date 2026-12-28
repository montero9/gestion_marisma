import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { Request, Response, NextFunction } from 'express';

const scryptAsync = promisify(crypto.scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number
) => Promise<Buffer>;

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

// El secreto nunca puede tener un valor público o predecible. En desarrollo se
// genera uno efímero; en producción la aplicación no arranca sin configurarlo.
const developmentSecret = crypto.randomBytes(48).toString('base64url');
function getSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL)) {
    throw new Error('[SEGURIDAD CRÍTICA] JWT_SECRET es obligatorio en producción y debe tener al menos 16 caracteres.');
  }
  return developmentSecret;
}

/**
 * Hashea una contraseña con salt aleatorio de 16 bytes usando crypto.scrypt nativo
 */
export function hashPassword(password: string): string {
  if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(`La contraseña debe ser texto válido de hasta ${MAX_PASSWORD_LENGTH} caracteres.`);
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64);
  return `${salt}:${derivedKey.toString('hex')}`;
}

/**
 * Verifica si una contraseña coincide con el hash almacenado en tiempo constante
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
      return false;
    }
    const [salt, key] = storedHash.split(':');
    if (!salt || !key) return false;
    const derivedKey = crypto.scryptSync(password, salt, 64);
    const keyBuffer = Buffer.from(key, 'hex');
    if (derivedKey.length !== keyBuffer.length) return false;
    return crypto.timingSafeEqual(derivedKey, keyBuffer);
  } catch {
    return false;
  }
}

/**
 * Versión asíncrona no bloqueante de hashPassword (evita bloquear el event loop)
 */
export async function hashPasswordAsync(password: string): Promise<string> {
  if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(`La contraseña debe ser texto válido de hasta ${MAX_PASSWORD_LENGTH} caracteres.`);
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = await scryptAsync(password, salt, 64);
  return `${salt}:${derivedKey.toString('hex')}`;
}

/**
 * Versión asíncrona no bloqueante de verifyPassword con comparación en tiempo constante
 */
export async function verifyPasswordAsync(password: string, storedHash: string): Promise<boolean> {
  try {
    if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
      return false;
    }
    if (typeof storedHash !== 'string' || !storedHash) return false;
    const [salt, key] = storedHash.split(':');
    if (!salt || !key) return false;
    const derivedKey = await scryptAsync(password, salt, 64);
    const keyBuffer = Buffer.from(key, 'hex');
    if (derivedKey.length !== keyBuffer.length) return false;
    return crypto.timingSafeEqual(derivedKey, keyBuffer);
  } catch {
    return false;
  }
}

// Hash ficticio precalculado para igualar tiempos de respuesta ante usuarios inexistentes/inactivos
export const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(24).toString('base64url'));

/**
 * Genera un token HMAC firmado (HS256) con vigencia de 24 horas y versión de sesión
 */
export function generateToken(payload: { id: string; username: string; rol: string; tv?: number }): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const data = Buffer.from(
    JSON.stringify({
      id: payload.id,
      username: payload.username,
      rol: payload.rol,
      tv: payload.tv ?? 1,
      iat: now,
      exp: now + 24 * 60 * 60, // 24 horas de validez
    })
  ).toString('base64url');

  const signature = crypto
    .createHmac('sha256', getSecret())
    .update(`${header}.${data}`)
    .digest('base64url');

  return `${header}.${data}.${signature}`;
}

/**
 * Valida un token y devuelve el payload decodificado o null
 */
export function verifyToken(token: string): { id: string; username: string; rol: string; tv?: number } | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, data, signature] = parts;

    const expectedSignature = crypto
      .createHmac('sha256', getSecret())
      .update(`${header}.${data}`)
      .digest('base64url');

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSignature);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= now) return null;

    return payload;
  } catch {
    return null;
  }
}

// Extensión de tipo Request para Express
export interface AuthenticatedRequest extends Request {
  user?: { id: string; username: string; rol: string; tv?: number };
}

export const AUTH_COOKIE_NAME = 'marisma_session';
const AUTH_COOKIE_MAX_AGE_SECONDS = 24 * 60 * 60;

function parseCookies(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const rawVal = pair.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

function isSecureCookieEnv(req?: Request): boolean {
  return (
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.VERCEL) ||
    req?.headers['x-forwarded-proto'] === 'https'
  );
}

/**
 * Emite el JWT de sesión en una cookie HttpOnly segura (inaccesible desde JavaScript)
 */
export function setAuthCookie(res: Response, token: string, req?: Request): void {
  const parts = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${AUTH_COOKIE_MAX_AGE_SECONDS}`,
  ];
  if (isSecureCookieEnv(req)) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}

/**
 * Elimina la cookie HttpOnly de sesión en el navegador
 */
export function clearAuthCookie(res: Response, req?: Request): void {
  const parts = [
    `${AUTH_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (isSecureCookieEnv(req)) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}

/**
 * Middleware de Autenticación: prioriza la cookie HttpOnly marisma_session y
 * mantiene compatibilidad opcional con cabecera Authorization: Bearer para scripts.
 * (No acepta tokens en la query string para evitar exposición en URLs/logs/historial.)
 */
export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const cookies = parseCookies(req.headers.cookie);
  let token: string | null = cookies[AUTH_COOKIE_NAME] || null;

  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice('Bearer '.length).trim() || null;
    }
  }

  if (!token) {
    return res.status(401).json({ error: 'Acceso no autorizado: Se requiere sesión activa' });
  }

  const payload = verifyToken(token);
  if (!payload) {
    clearAuthCookie(res, req);
    return res.status(401).json({ error: 'Sesión expirada o token inválido' });
  }

  req.user = payload;
  next();
}

/**
 * Middleware de Autorización: exige rol ADMINISTRADOR
 */
export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Acceso no autorizado' });
  }
  if (req.user.rol !== 'ADMINISTRADOR') {
    return res.status(403).json({ error: 'Permisos insuficientes: Requiere rol Administrador' });
  }
  next();
}
