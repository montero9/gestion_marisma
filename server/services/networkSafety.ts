import dns from 'node:dns/promises';
import net from 'node:net';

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
 * Determina si una dirección IPv4 o IPv6 pertenece a un rango privado, loopback,
 * link-local, CGNAT, multicast o reservado (protección SSRF).
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const clean = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;

  const version = net.isIP(clean);
  if (version === 4) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (version === 6) {
    // Strip zone ID if present (e.g., fe80::1%eth0)
    const ip = clean.split('%')[0];
    if (ip === '::' || ip === '::1') return true;
    if (/^fe[89ab][0-9a-f]?:/i.test(ip) || ip.startsWith('fe80:')) return true; // fe80::/10
    if (/^f[cd][0-9a-f]{2}:/i.test(ip) || /^f[cd][0-9a-f]?:/i.test(ip)) return true; // fc00::/7

    // IPv4-mapped IPv6 (::ffff:a.b.c.d or hex ::ffff:xxxx:xxxx)
    if (ip.startsWith('::ffff:')) {
      const suffix = ip.slice('::ffff:'.length);
      if (net.isIP(suffix) === 4) {
        return isPrivateOrReservedIpv4(suffix);
      }
      const hexParts = suffix.split(':');
      if (hexParts.length === 2 && /^[0-9a-f]{1,4}$/.test(hexParts[0]) && /^[0-9a-f]{1,4}$/.test(hexParts[1])) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIpv4(ipv4);
      }
      return true;
    }

    // Handle expanded forms of loopback/unspecified (0:0:0:0:0:0:0:1 / 0:0:0:0:0:0:0:0)
    const normalizedZero = ip.replace(/(^|:)0+(?=[0-9a-f])/gi, '$1');
    if (normalizedZero === '0:0:0:0:0:0:0:0' || normalizedZero === '0:0:0:0:0:0:0:1') return true;
    if (normalizedZero.startsWith('0:0:0:0:0:ffff:')) return true;
    if (ip.startsWith('ff')) return true; // multicast ff00::/8

    return false;
  }

  // Not a valid IP literal
  return true;
}

function isMetadataHostname(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    clean === '169.254.169.254' ||
    clean === 'metadata.google.internal' ||
    clean.endsWith('.internal')
  );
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
 */
export async function assertSafeExternalHost(
  host: string,
  options: { allowLocalInDev?: boolean } = {}
): Promise<void> {
  const cleanHost = String(host || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!cleanHost) {
    throw new Error('El servidor especificado no es válido.');
  }

  if (isMetadataHostname(cleanHost)) {
    throw new Error('El servidor especificado está bloqueado por seguridad.');
  }

  const isProd = process.env.NODE_ENV === 'production';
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
  if (net.isIP(cleanHost) !== 0) {
    if (cleanHost === '169.254.169.254' || (!allowLocal && isPrivateOrReservedIp(cleanHost))) {
      throw new Error('La dirección IP especificada está restringida por seguridad.');
    }
    return;
  }

  // Resolución DNS para evitar bypass mediante dominios que apunten a IPs privadas/internas
  const records = await dns.lookup(cleanHost, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error('No se pudo resolver la dirección del servidor especificado.');
  }

  for (const addr of records) {
    const ip = String(addr.address || '').toLowerCase();
    if (ip === '169.254.169.254' || ip.endsWith('169.254.169.254')) {
      throw new Error('El servidor resuelve a una dirección de metadatos bloqueada por seguridad.');
    }
    if (!allowLocal && isPrivateOrReservedIp(ip)) {
      throw new Error('El servidor resuelve a una dirección de red privada o restringida por seguridad.');
    }
  }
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

    const isProd = process.env.NODE_ENV === 'production';
    const isLocalHost =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname === '0.0.0.0';

    if (isProd) {
      if (parsed.protocol !== 'https:') return false;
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
 */
export async function assertSafeAiBaseUrl(rawUrl: string): Promise<void> {
  if (!rawUrl || !rawUrl.trim()) return;
  if (!isSafeAiBaseUrl(rawUrl)) {
    throw new Error('La URL base configurada no es válida o está bloqueada por seguridad.');
  }

  const parsed = new URL(rawUrl.trim());
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isProd = process.env.NODE_ENV === 'production';

  if (net.isIP(hostname) !== 0) {
    if (hostname === '169.254.169.254' || (isProd && isPrivateOrReservedIp(hostname))) {
      throw new Error('La URL base apunta a una dirección restringida por seguridad.');
    }
    return;
  }

  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error('No se pudo resolver el host de la URL base de IA.');
  }

  for (const addr of records) {
    const ip = String(addr.address || '').toLowerCase();
    if (ip === '169.254.169.254' || ip.endsWith('169.254.169.254')) {
      throw new Error('La URL base resuelve a una dirección de metadatos bloqueada por seguridad.');
    }
    if (isProd && isPrivateOrReservedIp(ip)) {
      throw new Error('La URL base resuelve a una dirección de red privada o restringida por seguridad.');
    }
  }
}
