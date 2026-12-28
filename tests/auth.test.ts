import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import {
  AUTH_COOKIE_NAME,
  MAX_PASSWORD_LENGTH,
  DUMMY_PASSWORD_HASH,
  hashPassword,
  verifyPassword,
  hashPasswordAsync,
  verifyPasswordAsync,
  generateToken,
  verifyToken,
  setAuthCookie,
  clearAuthCookie,
  requireAuth,
  requireAdmin,
  type AuthenticatedRequest,
} from '../server/auth';

const originalNodeEnv = process.env.NODE_ENV;
const originalVercel = process.env.VERCEL;

function createMockRes() {
  const headers: Record<string, string[]> = {};
  let statusCode = 200;
  let jsonBody: unknown = undefined;

  const res = {
    append(name: string, value: string) {
      const key = name.toLowerCase();
      headers[key] = headers[key] || [];
      headers[key].push(value);
      return res;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(body: unknown) {
      jsonBody = body;
      return res;
    },
    getHeaders: () => headers,
    getStatus: () => statusCode,
    getJson: () => jsonBody,
  };

  return res as unknown as Response & {
    getHeaders: () => Record<string, string[]>;
    getStatus: () => number;
    getJson: () => unknown;
  };
}

function createMockResWithCookieHelper() {
  const base = createMockRes();
  return Object.assign(base, {
    getSetCookie: () => base.getHeaders()['set-cookie']?.[0] ?? '',
  });
}

afterEach(() => {
  vi.useRealTimers();
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  if (originalVercel === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = originalVercel;
});

describe('hashPassword y verifyPassword', () => {
  it('genera hashes distintos con salt aleatorio y verifica en tiempo constante', () => {
    const hash1 = hashPassword('ClaveSegura2026!');
    const hash2 = hashPassword('ClaveSegura2026!');

    expect(hash1).not.toBe(hash2);
    expect(verifyPassword('ClaveSegura2026!', hash1)).toBe(true);
    expect(verifyPassword('ClaveSegura2026!', hash2)).toBe(true);
    expect(verifyPassword('OtraClave', hash1)).toBe(false);
    expect(verifyPassword('ClaveSegura2026!', 'formato-invalido')).toBe(false);
    expect(verifyPassword('ClaveSegura2026!', '')).toBe(false);
  });

  it('soporta hashPasswordAsync y verifyPasswordAsync y rechaza contraseñas > MAX_PASSWORD_LENGTH', async () => {
    const tooLong = 'a'.repeat(MAX_PASSWORD_LENGTH + 1);
    expect(() => hashPassword(tooLong)).toThrow();
    await expect(hashPasswordAsync(tooLong)).rejects.toThrow();
    expect(verifyPassword(tooLong, DUMMY_PASSWORD_HASH)).toBe(false);
    expect(await verifyPasswordAsync(tooLong, DUMMY_PASSWORD_HASH)).toBe(false);

    const hash = await hashPasswordAsync('ClaveAsincrona2026!');
    expect(await verifyPasswordAsync('ClaveAsincrona2026!', hash)).toBe(true);
    expect(await verifyPasswordAsync('Incorrecta', hash)).toBe(false);
    expect(await verifyPasswordAsync('Cualquiera', DUMMY_PASSWORD_HASH)).toBe(false);
  });
});

describe('generateToken y verifyToken', () => {
  it('firma y valida correctamente un token con vigencia de 24 horas', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));

    const token = generateToken({
      id: 'u-1',
      username: 'admin',
      rol: 'ADMINISTRADOR',
      tv: 3,
    });

    const payload = verifyToken(token);
    expect(payload).toMatchObject({
      id: 'u-1',
      username: 'admin',
      rol: 'ADMINISTRADOR',
      tv: 3,
    });

    // Avanzar más de 24 horas -> expirado
    vi.advanceTimersByTime(24 * 60 * 60 * 1000 + 1000);
    expect(verifyToken(token)).toBeNull();
  });

  it('rechaza tokens con firma manipulada o formato malformado', () => {
    const token = generateToken({ id: 'u-2', username: 'consulta', rol: 'CONSULTA' });
    const parts = token.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -1)}${parts[2].endsWith('a') ? 'b' : 'a'}`;

    expect(verifyToken(tampered)).toBeNull();
    expect(verifyToken('no-es-un-jwt')).toBeNull();
    expect(verifyToken('a.b')).toBeNull();
  });
});

describe('setAuthCookie y clearAuthCookie', () => {
  it('emite cookie HttpOnly, SameSite=Lax, Path=/ y añade Secure en HTTPS o producción', () => {
    delete process.env.VERCEL;
    process.env.NODE_ENV = 'development';

    const resDev = createMockResWithCookieHelper();
    setAuthCookie(resDev, 'tok123', { headers: {} } as Request);
    const devCookie = resDev.getSetCookie();
    expect(devCookie).toContain(`${AUTH_COOKIE_NAME}=tok123`);
    expect(devCookie).toContain('HttpOnly');
    expect(devCookie).toContain('SameSite=Lax');
    expect(devCookie).toContain('Path=/');
    expect(devCookie).toContain('Max-Age=86400');
    expect(devCookie).not.toContain('Secure');

    const resHttps = createMockResWithCookieHelper();
    setAuthCookie(resHttps, 'tok123', { headers: { 'x-forwarded-proto': 'https' } } as unknown as Request);
    expect(resHttps.getSetCookie()).toContain('Secure');

    process.env.NODE_ENV = 'production';
    const resProd = createMockResWithCookieHelper();
    setAuthCookie(resProd, 'tok123', { headers: {} } as Request);
    expect(resProd.getSetCookie()).toContain('Secure');
  });

  it('clearAuthCookie expira la cookie inmediatamente', () => {
    const res = createMockResWithCookieHelper();
    clearAuthCookie(res, { headers: {} } as Request);
    const cookie = res.getSetCookie();
    expect(cookie).toContain(`${AUTH_COOKIE_NAME}=;`);
    expect(cookie).toContain('Max-Age=0');
    expect(cookie).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    expect(cookie).toContain('HttpOnly');
  });
});

describe('requireAuth y requireAdmin', () => {
  it('requireAuth acepta cookie HttpOnly y cabecera Bearer opcional', () => {
    const token = generateToken({ id: 'u-1', username: 'admin', rol: 'ADMINISTRADOR', tv: 2 });

    const reqCookie = { headers: { cookie: `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}` }, query: {} } as unknown as AuthenticatedRequest;
    const resCookie = createMockRes();
    const nextCookie = vi.fn() as unknown as NextFunction;
    requireAuth(reqCookie, resCookie, nextCookie);
    expect(nextCookie).toHaveBeenCalledTimes(1);
    expect(reqCookie.user?.username).toBe('admin');

    const reqBearer = { headers: { authorization: `Bearer ${token}` }, query: {} } as unknown as AuthenticatedRequest;
    const resBearer = createMockRes();
    const nextBearer = vi.fn() as unknown as NextFunction;
    requireAuth(reqBearer, resBearer, nextBearer);
    expect(nextBearer).toHaveBeenCalledTimes(1);
    expect(reqBearer.user?.id).toBe('u-1');
  });

  it('requireAuth rechaza peticiones sin token o con token solo en query string', () => {
    const token = generateToken({ id: 'u-1', username: 'admin', rol: 'ADMINISTRADOR' });

    const reqEmpty = { headers: {}, query: {} } as unknown as AuthenticatedRequest;
    const resEmpty = createMockRes();
    const nextEmpty = vi.fn() as unknown as NextFunction;
    requireAuth(reqEmpty, resEmpty, nextEmpty);
    expect(nextEmpty).not.toHaveBeenCalled();
    expect(resEmpty.getStatus()).toBe(401);

    const reqQuery = { headers: {}, query: { token } } as unknown as AuthenticatedRequest;
    const resQuery = createMockRes();
    const nextQuery = vi.fn() as unknown as NextFunction;
    requireAuth(reqQuery, resQuery, nextQuery);
    expect(nextQuery).not.toHaveBeenCalled();
    expect(resQuery.getStatus()).toBe(401);
  });

  it('requireAuth rechaza token inválido y limpia la cookie de sesión', () => {
    const req = { headers: { cookie: `${AUTH_COOKIE_NAME}=token-falso` }, query: {} } as unknown as AuthenticatedRequest;
    const res = createMockResWithCookieHelper();
    const next = vi.fn() as unknown as NextFunction;

    requireAuth(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.getStatus()).toBe(401);
    expect(res.getSetCookie()).toContain('Max-Age=0');
  });

  it('requireAdmin exige usuario autenticado y rol ADMINISTRADOR', () => {
    const next1 = vi.fn() as unknown as NextFunction;
    const res1 = createMockRes();
    requireAdmin({} as AuthenticatedRequest, res1, next1);
    expect(res1.getStatus()).toBe(401);
    expect(next1).not.toHaveBeenCalled();

    const next2 = vi.fn() as unknown as NextFunction;
    const res2 = createMockRes();
    requireAdmin({ user: { id: '2', username: 'lector', rol: 'CONSULTA' } } as AuthenticatedRequest, res2, next2);
    expect(res2.getStatus()).toBe(403);
    expect(next2).not.toHaveBeenCalled();

    const next3 = vi.fn() as unknown as NextFunction;
    const res3 = createMockRes();
    requireAdmin({ user: { id: '1', username: 'admin', rol: 'ADMINISTRADOR' } } as AuthenticatedRequest, res3, next3);
    expect(next3).toHaveBeenCalledTimes(1);
  });
});
