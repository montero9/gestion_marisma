import nodemailer, { type SendMailOptions } from 'nodemailer';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import tls from 'tls';
import { SmtpConfig, EntradaRemesa, User } from '../../src/types/marisma.js';
import { dataAdapter } from '../dataAdapter.js';
import {
  isPrivateOrReservedIp,
  isSafeSmtpHost,
  assertSafeExternalHost,
  isAllowedSmtpPort,
  type ResolvedExternalHost,
} from './networkSafety.js';

export { isPrivateOrReservedIp, isSafeSmtpHost, assertSafeExternalHost, isAllowedSmtpPort };

// Clave y algoritmo para blindar y cifrar contraseñas en reposo (AES-256-GCM)
const ALGORITHM = 'aes-256-gcm';
const MAX_EMAIL_ATTACHMENTS_BYTES = 20 * 1024 * 1024; // 20 MB acumulado
const devFallbackEncryptionSecret = crypto.randomBytes(32).toString('base64url');
let cachedEncryptionKey: Buffer | null = null;
let cachedKeyMaterial = '';
let warnedEncryptionFallback = false;

function isProdEnv(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

function getEncryptionKey(): Buffer {
  const hasDedicatedSecret = Boolean(process.env.ENCRYPTION_SECRET);
  const hasDedicatedSalt = Boolean(process.env.ENCRYPTION_SALT);
  const secretForEncryption = process.env.ENCRYPTION_SECRET || process.env.JWT_SECRET;
  if (!secretForEncryption && isProdEnv()) {
    throw new Error('[SEGURIDAD CRÍTICA] Debe configurar ENCRYPTION_SECRET (o JWT_SECRET) en las variables de entorno.');
  }
  if (isProdEnv() && !warnedEncryptionFallback && (!hasDedicatedSecret || !hasDedicatedSalt)) {
    warnedEncryptionFallback = true;
    console.warn(
      '[SEGURIDAD] Recomendación: configure ENCRYPTION_SECRET y ENCRYPTION_SALT independientes de JWT_SECRET en producción.'
    );
  }
  const effectiveSecret = secretForEncryption || devFallbackEncryptionSecret;
  const effectiveSalt = process.env.ENCRYPTION_SALT || 'marisma_salt';
  const material = `${effectiveSecret}\0${effectiveSalt}`;
  if (!cachedEncryptionKey || cachedKeyMaterial !== material) {
    cachedEncryptionKey = crypto.scryptSync(effectiveSecret, effectiveSalt, 32);
    cachedKeyMaterial = material;
  }
  return cachedEncryptionKey;
}

export function encryptPassword(plainText: string): string {
  if (!plainText) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, getEncryptionKey(), iv);
  let encrypted = cipher.update(plainText, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return `enc:${iv.toString('hex')}:${authTag}:${encrypted}`;
}

export function decryptPassword(cipherText: string): string {
  if (!cipherText) return '';
  if (!cipherText.startsWith('enc:')) {
    // Compatibilidad temporal con valores heredados anteriores al cifrado
    return cipherText;
  }
  try {
    const parts = cipherText.split(':');
    if (parts.length !== 4) {
      throw new Error('Formato de secreto cifrado inválido');
    }
    const [, ivHex, authTagHex, encryptedHex] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');
    if (iv.length !== 12 || authTag.length !== 16) {
      throw new Error('Longitud de IV o etiqueta GCM inválida');
    }
    const decipher = crypto.createDecipheriv(ALGORITHM, getEncryptionKey(), iv, {
      authTagLength: 16,
    });
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (err) {
    console.error('Error descifrando secreto en reposo:', err);
    return '';
  }
}

export async function getSmtpConfig(): Promise<SmtpConfig> {
  const host = process.env.SMTP_HOST || (await dataAdapter.getSetting('entradas_smtp_host')) || '';
  const port = parseInt(
    process.env.SMTP_PORT || (await dataAdapter.getSetting('entradas_smtp_port')) || '587',
    10
  );
  const secure =
    process.env.SMTP_SECURE !== undefined
      ? process.env.SMTP_SECURE === 'true'
      : (await dataAdapter.getSetting('entradas_smtp_secure')) === 'true';
  const user = process.env.SMTP_USER || (await dataAdapter.getSetting('entradas_smtp_user')) || '';

  // Primero verificar si está en variables de entorno (máxima seguridad)
  let pass = process.env.SMTP_PASS || '';
  if (!pass) {
    const rawPass = (await dataAdapter.getSetting('entradas_smtp_pass')) || '';
    pass = decryptPassword(rawPass);
  }

  const fromName =
    process.env.SMTP_FROM_NAME ||
    (await dataAdapter.getSetting('entradas_smtp_from_name')) ||
    'Ayuntamiento de Hinojos - Control Ganadero';
  const destinatarios =
    process.env.SMTP_DESTINATARIOS ||
    (await dataAdapter.getSetting('entradas_email_destinatarios')) ||
    '';
  const bcc =
    process.env.SMTP_BCC || (await dataAdapter.getSetting('entradas_email_bcc')) || '';

  return {
    host,
    port,
    secure,
    user,
    pass,
    fromName,
    destinatarios,
    bcc,
  };
}

/**
 * Crea un transporter SMTP manteniendo verificación estricta de CA en producción,
 * fijando la IP previamente validada (anti DNS Rebinding), exigiendo STARTTLS en
 * conexiones no implícitas y validando el certificado legítimo de la Diputación
 * de Huelva (*.diphuelva.es) cuando se utiliza el alias municipal smtp.hinojos.es.
 */
function createSmtpTransporter(
  config: {
    host: string;
    port?: number;
    secure?: boolean;
    user: string;
    pass: string;
  },
  resolved: ResolvedExternalHost
) {
  const cleanHost = config.host.trim().toLowerCase();
  const effectivePort = config.port || 587;
  if (!isAllowedSmtpPort(effectivePort)) {
    throw new Error('El puerto SMTP no está permitido. Use 25, 465, 587 o 2525.');
  }
  const isProd = isProdEnv();
  const isSecure = config.secure ?? effectivePort === 465;
  const allowSelfSigned = !isProd || process.env.SMTP_ALLOW_SELFSIGNED === 'true';

  return nodemailer.createTransport({
    host: resolved.address,
    port: effectivePort,
    secure: isSecure,
    requireTLS: isProd && !isSecure,
    auth: {
      user: config.user,
      pass: config.pass,
    },
    tls: {
      servername: cleanHost,
      rejectUnauthorized: !allowSelfSigned,
      checkServerIdentity: (_hostname, cert) => {
        const defaultErr = tls.checkServerIdentity(cleanHost, cert);
        if (!defaultErr) return undefined;

        if (cleanHost === 'smtp.hinojos.es') {
          const diphuelvaErr = tls.checkServerIdentity('smtp.diphuelva.es', cert);
          if (!diphuelvaErr) return undefined;
        }

        return defaultErr;
      },
    },
  });
}

export async function testSmtpConnection(config: SmtpConfig, testRecipient?: string) {
  if (!config.host || !config.user) {
    throw new Error('Faltan datos de configuración SMTP (servidor o usuario)');
  }

  const resolved = await assertSafeExternalHost(config.host);

  const effectivePort = config.port || 587;
  if (!isAllowedSmtpPort(effectivePort)) {
    throw new Error('El puerto SMTP no está permitido. Use 25, 465, 587 o 2525.');
  }

  const transporter = createSmtpTransporter({ ...config, port: effectivePort }, resolved);

  await transporter.verify();

  if (testRecipient && testRecipient.trim()) {
    await transporter.sendMail({
      from: { name: config.fromName, address: config.user },
      to: testRecipient.trim(),
      subject: 'Prueba de Conexión SMTP - Control Ganadero Hinojos',
      text: 'Este es un mensaje de prueba emitido desde la aplicación de Gestión Marisma de Hinojos para verificar la correcta configuración del servidor de correo.',
    });
  }

  return { success: true, message: 'Conexión SMTP verificada correctamente' };
}

export async function sendEntradaEmail(params: {
  remesa: EntradaRemesa;
  odsBuffer: Buffer;
  destinatariosOverride?: string;
  user: User;
}) {
  const { remesa, odsBuffer, destinatariosOverride, user } = params;
  const config = await getSmtpConfig();

  if (!config.host || !config.user) {
    throw new Error('El servidor SMTP no está configurado en Ajustes. Configure primero las credenciales de correo.');
  }

  const resolved = await assertSafeExternalHost(config.host);

  const targetRecipients = destinatariosOverride && destinatariosOverride.trim()
    ? destinatariosOverride.trim()
    : config.destinatarios;

  if (!targetRecipients) {
    throw new Error('No se han definido destinatarios para el Espacio Natural de Doñana.');
  }

  const recipientsList = targetRecipients
    .split(/[,;]+/)
    .map((e) => e.trim())
    .filter((e) => e.length > 0);

  if (recipientsList.length === 0) {
    throw new Error('La lista de destinatarios está vacía.');
  }

  // Lista BCC para copia oculta: configurada + opcionalmente el email del usuario logueado
  const bccList: string[] = [];
  if (config.bcc) {
    config.bcc.split(/[,;]+/).forEach((e) => {
      const clean = e.trim();
      if (clean && !bccList.includes(clean)) bccList.push(clean);
    });
  }
  if (user.email && user.email.includes('@') && !bccList.includes(user.email.trim())) {
    bccList.push(user.email.trim());
  }

  const transporter = createSmtpTransporter(config, resolved);

  const shortCamp = (remesa.campana || '2026-2027')
    .trim()
    .replace(/\b20(\d{2})\b/g, '$1')
    .replace(/[\\/:*?"<>|]/g, '-');
  const cleanFileName = `SOLICITUD PERMISOS ENTRADA GANADEROS AYTO HINOJOS ${shortCamp}.xlsx`;

  const year =
    remesa.fechas && remesa.fechas.length > 0 && remesa.fechas[0]
      ? remesa.fechas[0].split('-')[0]
      : new Date().getFullYear().toString();

  let diasFormateados = (remesa.diasTexto || remesa.tituloOficial || '').trim();
  if (diasFormateados && !diasFormateados.includes(year)) {
    diasFormateados = `${diasFormateados} de ${year}`;
  }
  // Normalizar días y meses a minúsculas
  diasFormateados = diasFormateados
    .replace(/\bMiércoles\b/g, 'miércoles')
    .replace(/\bMiercoles\b/g, 'miércoles')
    .replace(/\bJueves\b/g, 'jueves')
    .replace(/\bSábado\b/g, 'sábado')
    .replace(/\bSabado\b/g, 'sábado')
    .replace(/\bDomingo\b/g, 'domingo')
    .replace(/\bNoviembre\b/g, 'noviembre')
    .replace(/\bDiciembre\b/g, 'diciembre')
    .replace(/\bEnero\b/g, 'enero')
    .replace(/\bFebrero\b/g, 'febrero')
    .replace(/\bMarzo\b/g, 'marzo')
    .replace(/\bAbril\b/g, 'abril')
    .replace(/\bMayo\b/g, 'mayo')
    .replace(/\bJunio\b/g, 'junio')
    .replace(/\bJulio\b/g, 'julio')
    .replace(/\bAgosto\b/g, 'agosto')
    .replace(/\bSeptiembre\b/g, 'septiembre')
    .replace(/\bOctubre\b/g, 'octubre');

  const diasConAno = diasFormateados || `${remesa.tituloOficial || 'Permisos'} ${year}`;

  // Preparar lista de archivos adjuntos (hoja XLSX principal + guías sanitarias y documentos de animales)
  const attachments: Array<{ filename: string; content: Buffer; contentType: string }> = [
    {
      filename: cleanFileName,
      content: odsBuffer,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  ];

  // Recopilar guías y documentos adjuntos de cada animal incluido en la remesa
  const attachedFilesSet = new Set<string>();
  const attachedGuideNames: string[] = [];
  let totalAttachmentsBytes = odsBuffer.length;
  const localDocsRoot = path.resolve(process.cwd(), 'uploads', 'documents');

  if (Array.isArray(remesa.personas)) {
    for (const persona of remesa.personas) {
      if (Array.isArray(persona.animales)) {
        for (const animal of persona.animales) {
          if (animal.guiaArchivoUrl) {
            const cleanUrl = String(animal.guiaArchivoUrl).split('?')[0].trim();
            if (!cleanUrl.startsWith('/uploads/documents/')) {
              console.warn(`[sendEntradaEmail] Ruta de adjunto omitida por no pertenecer a /uploads/documents/: ${cleanUrl}`);
              continue;
            }
            const rawFilename = path.basename(cleanUrl);
            if (!rawFilename || !/^[a-zA-Z0-9._-]+$/.test(rawFilename)) {
              continue;
            }
            if (!attachedFilesSet.has(rawFilename)) {
              attachedFilesSet.add(rawFilename);

              let fileBuffer: Buffer | null = null;
              // 1. Intentar descargar de Cloudflare R2
              try {
                const { data, error } = await dataAdapter.downloadDocument(rawFilename);
                if (data && !error) {
                  fileBuffer = data;
                }
              } catch (storageErr) {
                console.warn(`[sendEntradaEmail] Error recuperando documento ${rawFilename} de R2:`, storageErr);
              }

              // 2. Si no se descargó de Storage, probar en almacenamiento local (uploads/documents)
              if (!fileBuffer) {
                try {
                  const localPath = path.resolve(localDocsRoot, rawFilename);
                  if (localPath.startsWith(localDocsRoot + path.sep) && fs.existsSync(localPath)) {
                    fileBuffer = fs.readFileSync(localPath);
                  }
                } catch (localErr) {
                  console.warn(`[sendEntradaEmail] Error leyendo documento local ${rawFilename}:`, localErr);
                }
              }

              if (fileBuffer) {
                if (totalAttachmentsBytes + fileBuffer.length > MAX_EMAIL_ATTACHMENTS_BYTES) {
                  throw new Error('El tamaño total de los documentos adjuntos supera el límite máximo permitido (20 MB).');
                }
                totalAttachmentsBytes += fileBuffer.length;
                // Nombre legible para el archivo adjunto en el correo
                const baseDisplayName = animal.guiaArchivoNombre || rawFilename;
                let cleanDisplayName = baseDisplayName.replace(/[^\w.-]/g, '_');
                if (!cleanDisplayName.toLowerCase().endsWith('.pdf') && !cleanDisplayName.toLowerCase().endsWith('.png') && !cleanDisplayName.toLowerCase().endsWith('.jpg')) {
                  cleanDisplayName = `${cleanDisplayName}.pdf`;
                }
                const contentType = cleanDisplayName.toLowerCase().endsWith('.png')
                  ? 'image/png'
                  : cleanDisplayName.toLowerCase().endsWith('.jpg') || cleanDisplayName.toLowerCase().endsWith('.jpeg')
                  ? 'image/jpeg'
                  : 'application/pdf';

                attachments.push({
                  filename: cleanDisplayName,
                  content: fileBuffer,
                  contentType,
                });
                attachedGuideNames.push(cleanDisplayName);
              }
            }
          }
        }
      }
    }
  }

  const subject = `Entradas Marisma- ${diasConAno}`;

  // Saludo dinámico según la hora en la zona horaria española (Europe/Madrid)
  const hourStr = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    hour: 'numeric',
    hour12: false,
  }).format(new Date());
  const hour = parseInt(hourStr, 10);
  const saludo = hour >= 6 && hour < 14 ? 'Buenos días:' : hour >= 14 && hour < 21 ? 'Buenas tardes:' : 'Buenas noches:';

  const textBody = `${saludo}

Adjunto a este correo le remito las entradas para acceder a la Marisma de Hinojos correspondientes a los días ${diasFormateados}.

Un saludo.
`;

  const mailOptions: SendMailOptions = {
    from: { name: config.fromName, address: config.user },
    to: recipientsList,
    bcc: bccList.length > 0 ? bccList : undefined,
    subject,
    text: textBody,
    attachments,
  };

  const info = await transporter.sendMail(mailOptions);

  return {
    success: true,
    messageId: info.messageId,
    recipients: recipientsList,
    bcc: bccList,
  };
}
