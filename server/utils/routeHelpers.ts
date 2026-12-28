import multer from 'multer';
import path from 'node:path';
import type { Response } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { AnimalDocument } from '../../src/types/marisma.js';
import type { AuthenticatedRequest } from '../auth.js';

export function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

/**
 * Envía errores al cliente sin filtrar detalles internos de BD, R2 o stack traces en producción.
 */
export function sendSafeError(
  res: Response,
  err: any,
  fallbackMessage = 'Error interno procesando la solicitud',
  defaultStatus = 500
) {
  const rawStatus =
    typeof err?.statusCode === 'number'
      ? err.statusCode
      : typeof err?.status === 'number'
      ? err.status
      : defaultStatus;
  const status = rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;

  if (status >= 500) {
    console.error('[SERVER ERROR]:', err?.message || err);
  }

  const shouldExpose = Boolean(err?.expose) || (status >= 400 && status < 500);
  if (shouldExpose && typeof err?.message === 'string' && err.message.trim()) {
    return res.status(status).json({ error: err.message });
  }

  if (!isProductionEnv() && typeof err?.message === 'string' && err.message.trim()) {
    return res.status(status).json({ error: err.message });
  }

  return res.status(status).json({ error: fallbackMessage });
}

const MIME_ALLOWED_EXTENSIONS: Record<string, string[]> = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'application/zip': ['.zip'],
};

/**
 * Verifica que la extensión del nombre de archivo corresponda al MIME declarado.
 */
export function extensionMatchesMime(filename: string, mimeType: string): boolean {
  const ext = path.extname(String(filename || '').trim().toLowerCase());
  const allowed = MIME_ALLOWED_EXTENSIONS[String(mimeType || '').trim().toLowerCase()];
  if (!ext || !allowed) return false;
  return allowed.includes(ext);
}

export async function auditLog(req: AuthenticatedRequest, accion: string, entidad: string, entidadId: string, detalles: any) {
  await dataAdapter.recordAudit({
    usuarioId: req.user?.id,
    usuarioNombre: req.user?.username || 'Sistema',
    usuarioRol: req.user?.rol || 'ADMINISTRADOR',
    accion,
    entidad,
    entidadId,
    detalles,
    ip: String(req.ip || req.socket.remoteAddress || ''),
  });
}

export const ALLOWED_DOC_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
export const MAX_DOC_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB (directo a R2 vía Presigned URL)
export const MAX_ZIP_SIZE_BYTES = 250 * 1024 * 1024; // 250 MB (directo a R2 vía Presigned URL)

export function inferMimeTypeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.ods')) return 'application/vnd.oasis.opendocument.spreadsheet';
  if (lower.endsWith('.zip')) return 'application/zip';
  return 'application/octet-stream';
}

export function formatFileSize(bytes: number): string {
  if (bytes > 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function getTodayDDMMYYYY(): string {
  const parts = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date());
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const year = parts.find((p) => p.type === 'year')?.value || String(new Date().getFullYear());
  return `${day}/${month}/${year}`;
}

export function sanitizeStorageSegment(value: string): string {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_');
}

// Configuración de Multer para subida de documentos a memoria (fallback legacy < 4.5 MB)
export const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_DOC_MIME_TYPES.has(file.mimetype)) return cb(new Error('Sólo se permiten PDF, JPG y PNG'));
    cb(null, true);
  },
});

// Configuración de Multer para restauración de copias de seguridad (.ZIP)
export const uploadZip = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB
  fileFilter: (_req, file, cb) => {
    if (!file.originalname.toLowerCase().endsWith('.zip')) {
      return cb(new Error('Sólo se permiten archivos de copia de seguridad en formato .ZIP'));
    }
    cb(null, true);
  },
});

export function hasValidSignature(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === 'application/pdf') return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (mimeType === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (mimeType === 'application/zip') {
    return (
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07)
    );
  }
  return false;
}

export async function verifyUploadedR2Signature(
  key: string,
  mimeType: string,
  maxBytes: number = MAX_DOC_SIZE_BYTES
): Promise<number> {
  const meta = await dataAdapter.headDocument(key);
  if (!meta) {
    throw new Error('El archivo no se encontró en el almacenamiento R2 tras la subida.');
  }
  if (meta.contentLength <= 0 || meta.contentLength > maxBytes) {
    await dataAdapter.deleteDocument(key).catch(() => {});
    throw new Error('El tamaño del archivo subido excede el límite máximo permitido.');
  }
  const headerBuf = await dataAdapter.downloadDocumentRange(key, 0, 7);
  if (!headerBuf || !hasValidSignature(headerBuf, mimeType)) {
    await dataAdapter.deleteDocument(key).catch(() => {});
    throw new Error('El contenido del archivo no coincide con el formato permitido.');
  }
  return meta.contentLength;
}

export function isEntradaLinkedDocument(doc?: Partial<AnimalDocument> | null): boolean {
  if (!doc) return false;
  if (doc.id && String(doc.id).startsWith('guia-')) return true;
  if (doc.url) {
    const filename = path.basename(doc.url.split('?')[0]);
    if (filename.startsWith('guia_')) return true;
  }
  return false;
}


export async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  let cursor = 0;
  const runners = Array.from({ length: limit }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      await worker(items[idx]);
    }
  });
  await Promise.all(runners);
}

