import { describe, it, expect, afterEach } from 'vitest';
import {
  isPrivateOrReservedIp,
  isSafeSmtpHost,
  isSafeAiBaseUrl,
  isAllowedSmtpPort,
  assertSafeExternalHost,
  assertSafeAiBaseUrl,
} from '../server/services/networkSafety';

const originalNodeEnv = process.env.NODE_ENV;

afterEach(() => {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

describe('isPrivateOrReservedIp', () => {
  it('bloquea direcciones IPv4 privadas, loopback, link-local, CGNAT, multicast y reservadas', () => {
    for (const ip of [
      '127.0.0.1',
      '10.0.0.1',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '224.0.0.1',
      '0.0.0.0',
    ]) {
      expect(isPrivateOrReservedIp(ip)).toBe(true);
    }
  });

  it('bloquea direcciones IPv6 loopback, link-local, ULA, IPv4-mapped, IPv4-compatible, NAT64, 6to4, site-local e inválidas', () => {
    for (const ip of [
      '::1',
      '::',
      '0::1',
      '0::ffff:127.0.0.1',
      'fe80::1',
      'fc00::1',
      'fd00:ec2::254',
      'fec0::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:0001',
      '::127.0.0.1',
      '::169.254.169.254',
      '64:ff9b::169.254.169.254',
      '64:ff9b:1::1',
      '2002:7f00:0001::',
      '100::1',
      '2001:db8::1',
      'no-es-ip',
      '',
    ]) {
      expect(isPrivateOrReservedIp(ip)).toBe(true);
    }
  });

  it('permite direcciones IPv4 e IPv6 públicas', () => {
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);
    expect(isPrivateOrReservedIp('1.1.1.1')).toBe(false);
    expect(isPrivateOrReservedIp('2606:4700:4700::1111')).toBe(false);
  });
});

describe('isSafeSmtpHost', () => {
  it('acepta dominios externos válidos e IPv4 públicas', () => {
    expect(isSafeSmtpHost('smtp.gmail.com')).toBe(true);
    expect(isSafeSmtpHost('1.1.1.1')).toBe(true);
  });

  it('rechaza hosts locales, privados, de metadatos, IPv6 literales y vacíos', () => {
    for (const host of [
      '',
      'localhost',
      '127.0.0.1',
      '192.168.1.10',
      '169.254.169.254',
      'metadata.google.internal',
      'db.internal',
      'nas.local',
      '[::1]',
    ]) {
      expect(isSafeSmtpHost(host)).toBe(false);
    }
  });
});

describe('isSafeAiBaseUrl', () => {
  it('permite URL vacía y HTTPS pública', () => {
    expect(isSafeAiBaseUrl('')).toBe(true);
    expect(isSafeAiBaseUrl('https://api.openai.com/v1')).toBe(true);
  });

  it('bloquea siempre metadatos cloud y protocolos no HTTP/HTTPS', () => {
    for (const url of [
      'http://169.254.169.254/latest/meta-data/',
      'https://metadata.google.internal/computeMetadata/v1/',
      'file:///etc/passwd',
      'ftp://example.com/model',
    ]) {
      expect(isSafeAiBaseUrl(url)).toBe(false);
    }
  });

  it('en producción bloquea HTTP, puertos no 443, localhost e IPs privadas', () => {
    process.env.NODE_ENV = 'production';
    expect(isSafeAiBaseUrl('http://api.openai.com/v1')).toBe(false);
    expect(isSafeAiBaseUrl('https://api.openai.com:8443/v1')).toBe(false);
    expect(isSafeAiBaseUrl('https://localhost:11434/v1')).toBe(false);
    expect(isSafeAiBaseUrl('https://192.168.1.5/v1')).toBe(false);
    expect(isSafeAiBaseUrl('https://[fd00:ec2::254]/latest')).toBe(false);
    expect(isSafeAiBaseUrl('https://api.openai.com:443/v1')).toBe(true);
  });

  it('restringe los puertos SMTP a los puertos estándar permitidos', () => {
    for (const port of [25, 465, 587, 2525]) {
      expect(isAllowedSmtpPort(port)).toBe(true);
    }
    for (const port of [0, 22, 80, 443, 3306, 5432, 6379, 8080, 65536]) {
      expect(isAllowedSmtpPort(port)).toBe(false);
    }
  });

  it('en desarrollo permite localhost pero bloquea metadatos e IPs privadas', () => {
    process.env.NODE_ENV = 'development';
    expect(isSafeAiBaseUrl('http://localhost:11434/v1')).toBe(true);
    expect(isSafeAiBaseUrl('http://169.254.169.254/v1')).toBe(false);
    expect(isSafeAiBaseUrl('http://192.168.1.5/v1')).toBe(false);
  });
});

describe('assertSafeExternalHost y assertSafeAiBaseUrl', () => {
  it('rechaza de forma asíncrona hosts de metadatos e IPs privadas', async () => {
    process.env.NODE_ENV = 'production';
    await expect(assertSafeExternalHost('169.254.169.254')).rejects.toThrow();
    await expect(assertSafeExternalHost('127.0.0.1')).rejects.toThrow();
    await expect(assertSafeExternalHost('metadata.google.internal')).rejects.toThrow();

    await expect(assertSafeAiBaseUrl('http://169.254.169.254/latest')).rejects.toThrow();
    await expect(assertSafeAiBaseUrl('https://192.168.1.10/v1')).rejects.toThrow();
    await expect(assertSafeAiBaseUrl('http://localhost:11434/v1')).rejects.toThrow();
  });
});
