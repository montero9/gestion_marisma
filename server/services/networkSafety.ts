import dns from 'node:dns/promises';
import net from 'node:net';

export const ALLOWED_SMTP_PORTS = new Set([25, 465, 587, 2525]);

export interface ResolvedExternalHost {
  address: string;
  family: 4 | 6;
  hostname: string;
}

function isProdEnv(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

export function isAllowedSmtpPort(port: number): boolean {
  return Number.isInteger(port) && ALLOWED_SMTP_PORTS.has(port);
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4+ reserved
  return false;
}

/**
 * Expande cualquier dirección IPv6 válida a 8 hextetos de 16 bits.
 * Soporta formas comprimidas (::, 0::1) y sufijos IPv4 embebidos (::ffff:127.0.0.1, ::127.0.0.1).
 */
function expandIpv6ToHextets(rawIp: string): number[] | null {
  let ip = rawIp.split('%')[0].toLowerCase().trim();
  if (!ip) return null;

  // Convertir sufijo IPv4 embebido a dos hextetos hexadecimales
  const lastColon = ip.lastIndexOf(':');
  if (lastColon !== -1) {
    const tail = ip.slice(lastColon + 1);
    if (tail.includes('.')) {
      const v4Parts = tail.split('.').map((p) => Number(p));
      if (v4Parts.length !== 4 || v4Parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
        return null;
      }
      const hi = ((v4Parts[0] << 8) | v4Parts[1]).toString(16);
      const lo = ((v4Parts[2] << 8) | v4Parts[3]).toString(16);
      ip = `${ip.slice(0, lastColon + 1)}${hi}:${lo}`;
    }
  }

  const dblParts = ip.split('::');
  if (dblParts.length > 2) return null;

  let left: string[] = [];
  let right: string[] = [];
  if (dblParts.length === 2) {
    left = dblParts[0] ? dblParts[0].split(':') : [];
    right = dblParts[1] ? dblParts[1].split(':') : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    const zeros = new Array<string>(missing).fill('0');
    const full = [...left, ...zeros, ...right];
    const nums = full.map((h) => (/^[0-9a-f]{1,4}$/.test(h) ? parseInt(h, 16) : NaN));
    return nums.some((n) => Number.isNaN(n)) ? null : nums;
  }

  const parts = ip.split(':');
  if (parts.length !== 8) return null;
  const nums = parts.map((h) => (/^[0-9a-f]{1,4}$/.test(h) ? parseInt(h, 16) : NaN));
  return nums.some((n) => Number.isNaN(n)) ? null : nums;
}

/**
 * Determina si una dirección IPv4 o IPv6 pertenece a un rango privado, loopback,
 * link-local, CGNAT, multicast, NAT64, 6to4, site-local, IPv4-compatible o reservado (protección SSRF).
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const clean = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;

  const ipNoZone = clean.split('%')[0];
  const version = net.isIP(ipNoZone);
  if (version === 4) {
    return isPrivateOrReservedIpv4(ipNoZone);
  }
  if (version === 6) {
    const h = expandIpv6ToHextets(ipNoZone);
    if (!h) return true;

    const first6Zero =
      h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0;

    // ::/128 (unspecified) y ::1/128 (loopback)
    if (first6Zero && h[6] === 0 && (h[7] === 0 || h[7] === 1)) return true;

    // ::/96 (IPv4-compatible IPv6 obsoleto, ej. ::127.0.0.1 o ::169.254.169.254)
    if (first6Zero) return true;

    // ::ffff:0:0/96 (IPv4-mapped IPv6)
    if (
      h[0] === 0 &&
      h[1] === 0 &&
      h[2] === 0 &&
      h[3] === 0 &&
      h[4] === 0 &&
      h[5] === 0xffff
    ) {
      const ipv4 = `${(h[6] >> 8) & 0xff}.${h[6] & 0xff}.${(h[7] >> 8) & 0xff}.${h[7] & 0xff}`;
      return isPrivateOrReservedIpv4(ipv4);
    }

    // 64:ff9b::/96 y 64:ff9b:1::/48 (NAT64)
    if (
      h[0] === 0x0064 &&
      h[1] === 0xff9b &&
      ((h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) || h[2] === 1)
    ) {
      return true;
    }

    // 100::/64 (discard-only)
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;

    // 2001:db8::/32 (documentación)
    if (h[0] === 0x2001 && h[1] === 0x0db8) return true;

    // 2002::/16 (6to4, puede encapsular IPv4 privada)
    if (h[0] === 0x2002) return true;

    // fc00::/7 (Unique Local Addresses - incluye AWS IMDS fd00:ec2::254)
    if ((h[0] & 0xfe00) === 0xfc00) return true;

    // fe80::/10 (Link-local)
    if ((h[0] & 0xffc0) === 0xfe80) return true;

    // fec0::/10 (Site-local obsoleto)
    if ((h[0] & 0xffc0) === 0xfec0) return true;

    // ff00::/8 (Multicast)
    if ((h[0] & 0xff00) === 0xff00) return true;

    return false;
  }

  // Not a valid IP literal
  return true;
}

function isMetadataHostname(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (
    clean === '169.254.169.254' ||
    clean === 'metadata.google.internal' ||
    clean.endsWith('.internal')
  ) {
    return true;
  }
  if (net.isIP(clean) === 6) {
    const h = expandIpv6ToHextets(clean);
    if (!h) return true;
    // AWS IPv6 IMDS: fd00:ec2::254
    if (
      h[0] === 0xfd00 &&
      h[1] === 0x0ec2 &&
      h[2] === 0 &&
      h[3] === 0 &&
      h[4] === 0 &&
      h[5] === 0 &&
      h[6] === 0 &&
      h[7] === 0x0254
    ) {
      return true;
    }
    // IPv4-mapped / IPv4-compatible 169.254.169.254
    if (
      h[0] === 0 &&
      h[1] === 0 &&
      h[2] === 0 &&
      h[3] === 0 &&
      h[4] === 0 &&
      (h[5] === 0 || h[5] === 0xffff) &&
      h[6] === 0xa9fe &&
      h[7] === 0xa9fe
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Crea una función lookup fijada a la IP previamente validada (evita DNS Rebinding / TOCTOU).
 */
export function createPinnedLookup(expectedHost: string, address: string, family: 4 | 6) {
  const normExpected = expectedHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    hostname: string,
    options: any,
    callback?: (err: NodeJS.ErrnoException | null, addr: any, fam?: number) => void
  ) => {
    const cb = typeof options === 'function' ? options : callback;
    const opts = typeof options === 'object' && options !== null ? options : {};
    if (typeof cb !== 'function') return;

    const clean = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (clean !== normExpected) {
      cb(new Error('Resolución DNS inesperada bloqueada por seguridad (anti-rebinding).'), '');
      return;
    }
    if (opts.all) {
      cb(null, [{ address, family }]);
      return;
    }
    cb(null, address, family);
  };
}

/**
 * Valida que un host SMTP sea una dirección externa segura y no una IP privada,
 * loopback, reservada o metadato de nube (SSRF).
 */
export function isSafeSmtpHost(host: string): boolean {
  if (!host || typeof host !== 'string') return false;
  const clean = host.trim().toLowerCase();
  if (!clean) return false;

  // Bloquear literales IPv6 o corchetes en host SMTP
  if (clean.includes(':') || clean.includes('[') || clean.includes(']')) {
    return false;
  }

  const blockedHosts = ['localhost', '0.0.0.0', '169.254.169.254', 'metadata.google.internal'];
  if (blockedHosts.includes(clean) || clean.endsWith('.internal') || clean.endsWith('.local')) {
    return false;
  }

  // Si es una IP literal, aceptar solo IPv4 pública
  if (net.isIP(clean) === 4) {
    return !isPrivateOrReservedIpv4(clean);
  }
  // Si parece una IP malformada (solo dígitos y puntos)
  if (/^[0-9.]+$/.test(clean)) {
    return false;
  }

  return /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(clean);
}

/**
 * Resuelve DNS y valida que el host externo no apunte a direcciones privadas o metadatos cloud.
 * Devuelve la IP validada para fijarla en la conexión y prevenir DNS Rebinding.
 */
export async function assertSafeExternalHost(
  host: string,
  options: { allowLocalInDev?: boolean } = {}
): Promise<ResolvedExternalHost> {
  const cleanHost = String(host || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!cleanHost) {
    throw new Error('El servidor especificado no es válido.');
  }

  if (isMetadataHostname(cleanHost)) {
    throw new Error('El servidor especificado está bloqueado por seguridad.');
  }

  const isProd = isProdEnv();
  const allowLocal = Boolean(options.allowLocalInDev && !isProd);

  if (!allowLocal) {
    if (!isSafeSmtpHost(cleanHost)) {
      throw new Error('El servidor especificado no es una dirección externa válida o está restringida por seguridad.');
    }
  } else {
    const isLocalHost = cleanHost === 'localhost' || cleanHost === '127.0.0.1' || cleanHost === '::1';
    if (!isLocalHost && !isSafeSmtpHost(cleanHost)) {
      throw new Error('El servidor especificado no es válido o está restringido por seguridad.');
    }
  }

  // Si ya es una IP literal
  const literalVersion = net.isIP(cleanHost);
  if (literalVersion !== 0) {
    if (isMetadataHostname(cleanHost) || (!allowLocal && isPrivateOrReservedIp(cleanHost))) {
      throw new Error('La dirección IP especificada está restringida por seguridad.');
    }
    return {
      address: cleanHost,
      family: literalVersion === 6 ? 6 : 4,
      hostname: cleanHost,
    };
  }

  // Resolución DNS para evitar bypass mediante dominios que apunten a IPs privadas/internas
  const records = await dns.lookup(cleanHost, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error('No se pudo resolver la dirección del servidor especificado.');
  }

  for (const addr of records) {
    const ip = String(addr.address || '').toLowerCase();
    if (isMetadataHostname(ip)) {
      throw new Error('El servidor resuelve a una dirección de metadatos bloqueada por seguridad.');
    }
    if (!allowLocal && isPrivateOrReservedIp(ip)) {
      throw new Error('El servidor resuelve a una dirección de red privada o restringida por seguridad.');
    }
  }

  const chosen = records[0];
  return {
    address: chosen.address,
    family: chosen.family === 6 ? 6 : 4,
    hostname: cleanHost,
  };
}

/**
 * Valida URL base personalizada evitando SSRF contra metadatos cloud e IPs privadas en producción.
 */
export function isSafeAiBaseUrl(rawUrl: string): boolean {
  if (!rawUrl || !rawUrl.trim()) return true;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }

    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!hostname) return false;

    // Bloquear siempre endpoints de metadatos cloud
    if (isMetadataHostname(hostname)) {
      return false;
    }

    const isProd = isProdEnv();
    const isLocalHost =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname === '0.0.0.0';

    if (isProd) {
      if (parsed.protocol !== 'https:') return false;
      if (parsed.port && parsed.port !== '443') return false;
      if (isLocalHost || hostname.endsWith('.local') || hostname.endsWith('.internal')) return false;
      if (net.isIP(hostname) !== 0 && isPrivateOrReservedIp(hostname)) return false;
    } else if (net.isIP(hostname) !== 0) {
      // En desarrollo solo permitir loopback o IPs públicas (nunca 169.254.x.x u otras)
      if (!isLocalHost && isPrivateOrReservedIp(hostname)) return false;
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Resuelve DNS de una URL base de IA y rechaza IPs privadas/reservadas en producción
 * o endpoints de metadatos cloud en cualquier entorno.
 * Devuelve la IP validada para fijarla en la petición HTTPS/HTTP y evitar DNS Rebinding.
 */
export async function assertSafeAiBaseUrl(rawUrl: string): Promise<ResolvedExternalHost | null> {
  if (!rawUrl || !rawUrl.trim()) return null;
  if (!isSafeAiBaseUrl(rawUrl)) {
    throw new Error('La URL base configurada no es válida o está bloqueada por seguridad.');
  }

  const parsed = new URL(rawUrl.trim());
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isProd = isProdEnv();

  const literalVersion = net.isIP(hostname);
  if (literalVersion !== 0) {
    if (isMetadataHostname(hostname) || (isProd && isPrivateOrReservedIp(hostname))) {
      throw new Error('La URL base apunta a una dirección restringida por seguridad.');
    }
    return {
      address: hostname,
      family: literalVersion === 6 ? 6 : 4,
      hostname,
    };
  }

  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error('No se pudo resolver el host de la URL base de IA.');
  }

  for (const addr of records) {
    const ip = String(addr.address || '').toLowerCase();
    if (isMetadataHostname(ip)) {
      throw new Error('La URL base resuelve a una dirección de metadatos bloqueada por seguridad.');
    }
    if (isProd && isPrivateOrReservedIp(ip)) {
      throw new Error('La URL base resuelve a una dirección de red privada o restringida por seguridad.');
    }
  }

  const chosen = records[0];
  return {
    address: chosen.address,
    family: chosen.family === 6 ? 6 : 4,
    hostname,
  };
}
