import express from 'express';
import cors from 'cors';
import multer from 'multer';
import dotenv from 'dotenv';
import JSZip from 'jszip';
import fs from 'node:fs';
import path from 'node:path';
import { OdsExportService } from './services/odsExportService.js';
import { generateEntradaXlsx, buildEntradaXlsxFilename } from './services/xlsxEntradasService.js';
import { sendEntradaEmail, testSmtpConnection, getSmtpConfig, encryptPassword, isSafeSmtpHost } from './services/emailService.js';
import {
  getPigganAiConfig,
  savePigganAiConfig,
  testPigganAiConnection,
  extractPigganBatchWithAi,
  chatWithPigganAi,
} from './services/pigganAiService.js';
import { dataAdapter } from './dataAdapter.js';
import { getR2EndpointOrigin, R2_BUCKET_NAME } from './r2Client.js';
import {
  Animal,
  AnimalDocument,
  AnimalType,
  Annotation,
  Owner,
  Stallion,
  Movement,
  User,
  Association,
  AuditLog,
  EntradaRemesa,
  EntradaPersona,
  EntradaAnimal,
  SmtpConfig,
  PigganImportMeta,
  PigganAnimalRecord,
} from '../src/types/marisma.js';
import {
  hashPassword,
  verifyPassword,
  generateToken,
  verifyToken,
  requireAuth,
  requireAdmin,
  AuthenticatedRequest,
} from './auth.js';

dotenv.config();

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3001;

// 1. Hardening y Cabeceras de Seguridad
app.disable('x-powered-by');

const configuredOrigins = new Set(
  (process.env.CORS_ORIGIN || '').split(',').map((origin) => origin.trim()).filter(Boolean)
);
const CANONICAL_PUBLIC_ORIGIN = (process.env.PUBLIC_ORIGIN || 'https://gestion-marisma.vercel.app')
  .trim()
  .replace(/\/+$/, '');
const allowedOrigins = new Set<string>([
  ...configuredOrigins,
  'https://gestion-marisma.vercel.app',
  ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL.trim()}`] : []),
]);

app.use((req, res, next) => {
  // En Vercel / Cloudflare el proxy maneja HTTPS en el Edge. Evitar llamar a req.secure directamente.
  // Redirigir siempre hacia el origen canónico (no confiar en req.headers.host sin validar).
  const proto = req.headers['x-forwarded-proto'];
  if (process.env.NODE_ENV === 'production' && proto === 'http') {
    const safePath = typeof req.url === 'string' && req.url.startsWith('/') && !req.url.startsWith('//')
      ? req.url
      : '/';
    return res.redirect(301, `${CANONICAL_PUBLIC_ORIGIN}${safePath}`);
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  
  const scriptSrc = process.env.NODE_ENV === 'production'
    ? "script-src 'self'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

  const frameAncestors = process.env.NODE_ENV === 'production'
    ? "frame-ancestors 'self';"
    : "frame-ancestors 'self' http://localhost:* http://127.0.0.1:*;";

  const r2Origin = getR2EndpointOrigin();
  const r2Wildcard = 'https://*.r2.cloudflarestorage.com';
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self'; ${scriptSrc}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: ${r2Wildcard} ${r2Origin}; font-src 'self' data:; frame-src 'self' blob: data: http://localhost:* http://127.0.0.1:* ${r2Wildcard} ${r2Origin}; object-src 'self' blob: data: ${r2Wildcard} ${r2Origin}; ${frameAncestors} connect-src 'self' http://localhost:* http://127.0.0.1:* https://*.supabase.co ${r2Wildcard} ${r2Origin} ws: wss:;`
  );

  next();
});

// 2. CORS y Parseo de Cargas
app.use(cors({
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
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// 3. Rate Limiter persistente en Supabase (tabla login_attempts: por IP y usuario)

// 4. Middlewares de Autenticación y Autorización
function requireActiveAuth(req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) {
  requireAuth(req, res, async () => {
    try {
      const user = await dataAdapter.getUserById(req.user!.id);
      if (!user || !user.activo) return res.status(401).json({ error: 'La cuenta no está activa' });
      const dbTokenVersion = Number(user.token_version ?? 1);
      const jwtTokenVersion = typeof req.user!.tv === 'number' ? req.user!.tv : 0;
      if (jwtTokenVersion !== dbTokenVersion) {
        return res.status(401).json({ error: 'La sesión ha sido cerrada o revocada. Inicie sesión de nuevo.' });
      }
      req.user = { id: user.id, username: user.username, rol: user.rol, tv: dbTokenVersion };
      next();
    } catch (err: any) {
      res.status(500).json({ error: 'Error validando sesión: ' + err.message });
    }
  });
}

app.use('/api', (req: AuthenticatedRequest, res, next) => {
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
});

// Helper de auditoría
async function auditLog(req: AuthenticatedRequest, accion: string, entidad: string, entidadId: string, detalles: any) {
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

const ALLOWED_DOC_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const MAX_DOC_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB (directo a R2 vía Presigned URL)
const MAX_ZIP_SIZE_BYTES = 250 * 1024 * 1024; // 250 MB (directo a R2 vía Presigned URL)

function inferMimeTypeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.ods')) return 'application/vnd.oasis.opendocument.spreadsheet';
  if (lower.endsWith('.zip')) return 'application/zip';
  return 'application/octet-stream';
}

function formatFileSize(bytes: number): string {
  if (bytes > 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function getTodayDDMMYYYY(): string {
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

function sanitizeStorageSegment(value: string): string {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_');
}

// Configuración de Multer para subida de documentos a memoria (fallback legacy < 4.5 MB)
const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_DOC_MIME_TYPES.has(file.mimetype)) return cb(new Error('Sólo se permiten PDF, JPG y PNG'));
    cb(null, true);
  },
});

// Configuración de Multer para restauración de copias de seguridad (.ZIP)
const uploadZip = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB
  fileFilter: (_req, file, cb) => {
    if (!file.originalname.toLowerCase().endsWith('.zip')) {
      return cb(new Error('Sólo se permiten archivos de copia de seguridad en formato .ZIP'));
    }
    cb(null, true);
  },
});

function hasValidSignature(buffer: Buffer, mimeType: string): boolean {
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

async function verifyUploadedR2Signature(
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

// ==========================================
// 1. HEALTHCHECK
// ==========================================
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    server: 'Sistema Ganadero Marisma de Hinojos API',
    database: 'Supabase PostgreSQL + Cloudflare R2',
  });
});

// ==========================================
// 2. BOOTSTRAP INICIAL
// ==========================================
app.get('/api/bootstrap', async (req: AuthenticatedRequest, res) => {
  try {
    const isAdmin = req.user?.rol === 'ADMINISTRADOR';
    const data = await dataAdapter.getBootstrap(isAdmin);
    res.json(data);
  } catch (error: any) {
    console.error('Error en /api/bootstrap:', error);
    res.status(500).json({ error: error.message || 'Error al obtener datos iniciales' });
  }
});

// ==========================================
// 3. ANIMALES Y PLAZAS
// ==========================================
app.get('/api/animals', async (req, res) => {
  try {
    const { campana, tipo } = req.query as { campana?: string; tipo?: string };
    const animals = await dataAdapter.getAnimals(campana, tipo);
    res.json(animals);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/animals/:id', async (req, res) => {
  try {
    const animal = await dataAdapter.getAnimalById(req.params.id);
    if (!animal) return res.status(404).json({ error: 'Animal no encontrado' });
    res.json(animal);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

function isEntradaLinkedDocument(doc?: Partial<AnimalDocument> | null): boolean {
  if (!doc) return false;
  if (doc.id && String(doc.id).startsWith('guia-')) return true;
  if (doc.url) {
    const filename = path.basename(doc.url.split('?')[0]);
    if (filename.startsWith('guia_')) return true;
  }
  return false;
}

async function saveAnimalWithLifecycle(
  req: AuthenticatedRequest,
  a: Animal,
  replacePlazaId?: string
): Promise<{ status: number; body: any }> {
  if (a.tipo === 'BOVINO') a.nombreAnimal = '';

  const cleanPlaza = (a.plazaNumero || '').trim().toUpperCase();
  if (cleanPlaza && !a.esPlazaVacante && a.estadoPresencia !== 'PLAZA_VACANTE') {
    const campaignAnimals = await dataAdapter.getAnimals(a.campana);
    const conflictingAnimals = campaignAnimals.filter(
      (other) =>
        other.id !== a.id &&
        (other.plazaNumero || '').trim().toUpperCase() === cleanPlaza
    );

    const blockingConflict = conflictingAnimals.find((other) => {
      const isVacant = Boolean(other.esPlazaVacante || other.estadoPresencia === 'PLAZA_VACANTE');
      const isExplicitTemporalReplace = Boolean(
        replacePlazaId && other.id === replacePlazaId && other.estadoPresencia === 'FUERA'
      );
      return !isVacant && !isExplicitTemporalReplace;
    });

    if (blockingConflict) {
      const label =
        blockingConflict.nombreAnimal ||
        blockingConflict.identificacion1 ||
        blockingConflict.id;
      return {
        status: 409,
        body: {
          error: `La plaza ${cleanPlaza} ya está ocupada por "${label}" (${blockingConflict.tipo}) en la campaña ${a.campana}.`,
        },
      };
    }

    for (const replaceable of conflictingAnimals) {
      await dataAdapter.deleteAnimal(replaceable.id);
    }
  }

  const existing = a.id ? await dataAdapter.getAnimalById(a.id) : null;
  if (existing && Array.isArray(existing.documentos)) {
    const nextIds = new Set((a.documentos || []).map((d) => d.id).filter(Boolean));
    const nextUrls = new Set((a.documentos || []).map((d) => d.url).filter(Boolean));

    for (const oldDoc of existing.documentos) {
      const stillPresent =
        (oldDoc.id && nextIds.has(oldDoc.id)) || (oldDoc.url && nextUrls.has(oldDoc.url));
      if (!stillPresent && isEntradaLinkedDocument(oldDoc)) {
        return {
          status: 400,
          body: {
            error:
              'No se puede eliminar desde la ficha del animal un documento subido desde Permisos de Entrada. Debe retirarlo desde la solicitud correspondiente en el módulo de Entradas.',
          },
        };
      }
    }
  }

  // Detectar cambio manual de propietario (para mantener misma trazabilidad que una permuta)
  const oldProp = (existing?.propietario || '').trim();
  const newProp = (a.propietario || '').trim();
  const isOwnerChangedManually = Boolean(
    existing &&
    !existing.esPlazaVacante &&
    !a.esPlazaVacante &&
    oldProp &&
    newProp &&
    oldProp.toLowerCase() !== newProp.toLowerCase()
  );

  if (isOwnerChangedManually) {
    a.anotaciones = [
      ...(a.anotaciones || []),
      {
        id: `ant-${Date.now()}-prop`,
        fecha: getTodayDDMMYYYY(),
        autor: req.user?.username || 'Administrador',
        categoria: 'DOCUMENTAL',
        texto: `Cambio de propietario: Titular anterior "${oldProp}" → Nuevo titular "${newProp}" (Plaza ${a.plazaNumero}).`,
      },
    ];
  }

  const saved = await dataAdapter.saveAnimal(a);

  if (existing && Array.isArray(existing.documentos)) {
    const nextUrls = new Set((a.documentos || []).map((d) => d.url).filter(Boolean));
    for (const oldDoc of existing.documentos) {
      if (oldDoc?.url && oldDoc.url.startsWith('/uploads/documents/') && !nextUrls.has(oldDoc.url)) {
        const filename = path.basename(oldDoc.url.split('?')[0]);
        if (filename && !filename.startsWith('guia_')) {
          await dataAdapter.deleteDocument(filename).catch(() => {});
        }
      }
    }
  }

  if (!existing) {
    await auditLog(req, 'ALTA', 'ANIMAL', saved.plazaNumero || saved.id, {
      tipo: saved.tipo,
      plaza: saved.plazaNumero,
      nombre: saved.nombreAnimal,
      titular: saved.propietario,
      crotal: saved.identificacion1,
      campana: saved.campana,
    });
    return { status: 201, body: saved };
  }

  if (isOwnerChangedManually) {
    await auditLog(req, 'CAMBIO_PROPIETARIO', 'ANIMAL', saved.plazaNumero || saved.id, {
      tipo: saved.tipo,
      plaza: saved.plazaNumero,
      nombre: saved.nombreAnimal,
      propietarioAnterior: oldProp,
      propietarioNuevo: newProp,
      campana: saved.campana,
    });
  } else {
    await auditLog(req, 'MODIFICACION', 'ANIMAL', saved.plazaNumero || saved.id, {
      tipo: saved.tipo,
      plaza: saved.plazaNumero,
      nombre: saved.nombreAnimal,
      titular: saved.propietario,
      campana: saved.campana,
    });
  }

  return { status: 200, body: saved };
}

app.post('/api/animals', async (req: AuthenticatedRequest, res) => {
  try {
    const { replacePlazaId, ...animalPayload } = (req.body || {}) as Animal & {
      replacePlazaId?: string;
    };
    const result = await saveAnimalWithLifecycle(req, animalPayload as Animal, replacePlazaId);
    res.status(result.status).json(result.body);
  } catch (error: any) {
    console.error('Error en POST /api/animals:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/animals/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const { replacePlazaId, ...animalPayload } = (req.body || {}) as Animal & {
      replacePlazaId?: string;
    };
    const a: Animal = animalPayload as Animal;
    a.id = req.params.id;
    const result = await saveAnimalWithLifecycle(req, a, replacePlazaId);
    res.status(result.status).json(result.body);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/animals/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const animal = await dataAdapter.getAnimalById(req.params.id);
    await dataAdapter.deleteAnimal(req.params.id);
    if (animal) {
      const docCount = (animal.documentos || []).length;
      await auditLog(req, 'BAJA', 'ANIMAL', animal.plazaNumero || animal.id, {
        tipo: animal.tipo,
        plaza: animal.plazaNumero,
        nombre: animal.nombreAnimal,
        titular: animal.propietario,
        archivosEliminados: docCount,
      });
    }
    res.json({ success: true, id: req.params.id });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/animals/swap', async (req: AuthenticatedRequest, res) => {
  try {
    const { animalAId, animalBId, motivo } = req.body;
    const autorVerificado = req.user?.username || 'Administrador';
    if (!animalAId || !animalBId) {
      return res.status(400).json({ error: 'Se requieren animalAId y animalBId' });
    }

    const animalA = await dataAdapter.getAnimalById(animalAId);
    const animalB = await dataAdapter.getAnimalById(animalBId);

    if (!animalA || !animalB) {
      return res.status(404).json({ error: 'Uno o ambos animales no existen' });
    }

    const plazaA = animalA.plazaNumero;
    const propA = animalA.propietario;
    const plazaB = animalB.plazaNumero;
    const propB = animalB.propietario;

    const dateStr = getTodayDDMMYYYY();
    const annotationTextA = motivo?.trim()
      ? `Permuta de plaza: El animal pasa a la Plaza ${plazaB} (Titular: ${propB}). Motivo: ${motivo.trim()}`
      : `Permuta de plaza: El animal pasa a la Plaza ${plazaB} (Titular: ${propB}).`;
    const annotationTextB = motivo?.trim()
      ? `Permuta de plaza: El animal pasa a la Plaza ${plazaA} (Titular: ${propA}). Motivo: ${motivo.trim()}`
      : `Permuta de plaza: El animal pasa a la Plaza ${plazaA} (Titular: ${propA}).`;

    animalA.anotaciones = [
      ...(animalA.anotaciones || []),
      {
        id: `ant-${Date.now()}-1`,
        fecha: dateStr,
        autor: autorVerificado,
        categoria: 'DOCUMENTAL',
        texto: annotationTextA,
      },
    ];
    animalA.plazaNumero = plazaB;
    animalA.propietario = propB;

    animalB.anotaciones = [
      ...(animalB.anotaciones || []),
      {
        id: `ant-${Date.now()}-2`,
        fecha: dateStr,
        autor: autorVerificado,
        categoria: 'DOCUMENTAL',
        texto: annotationTextB,
      },
    ];
    animalB.plazaNumero = plazaA;
    animalB.propietario = propA;

    await dataAdapter.saveAnimal(animalA);
    await dataAdapter.saveAnimal(animalB);

    await auditLog(req, 'PERMUTA', 'ANIMAL', `${plazaA} <-> ${plazaB}`, {
      animalA: { id: animalA.id, nombre: animalA.nombreAnimal, plazaAnterior: plazaA, plazaNueva: plazaB },
      animalB: { id: animalB.id, nombre: animalB.nombreAnimal, plazaAnterior: plazaB, plazaNueva: plazaA },
      motivo: motivo || 'Permuta municipal',
    });

    res.json({ success: true, animalA, animalB });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

function parseServerPlazaCode(plazaNumero?: string): { prefix: string; num: number; padLen: number } | null {
  if (!plazaNumero) return null;
  const clean = plazaNumero.trim().toUpperCase();
  const match = clean.match(/^([A-Z]+)(\d+)$/);
  if (!match) return null;
  const num = parseInt(match[2], 10);
  if (Number.isNaN(num) || num < 1) return null;
  return {
    prefix: match[1],
    num,
    padLen: Math.max(3, match[2].length),
  };
}

function formatServerPlazaCode(prefix: string, num: number, padLen = 3): string {
  return `${prefix.trim().toUpperCase()}${String(Math.max(1, num)).padStart(Math.max(3, padLen), '0')}`;
}

function buildReservedPlazaAnimal(params: {
  id: string;
  tipo: 'EQUINO' | 'BOVINO';
  campana: string;
  plazaNumero: string;
  propietario: string;
  autor: string;
  nota: string;
}): Animal {
  const nowIso = new Date().toISOString();
  const todayStr = getTodayDDMMYYYY();
  return {
    id: params.id,
    tipo: params.tipo,
    campana: params.campana,
    plazaNumero: params.plazaNumero,
    propietario: params.propietario,
    finca: 'HINOJOS',
    identificacion1: '',
    identificacion2: '',
    nombreAnimal: 'PLAZA VACANTE',
    sexo: 'H',
    fechaNacimiento: '',
    capa: '',
    fechaUltimaRevision: todayStr,
    estadoPresencia: 'PLAZA_VACANTE',
    esPlazaVacante: true,
    fechaSalidaMarisma: todayStr,
    documentos: [],
    anotaciones: [
      {
        id: `ant-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fecha: todayStr,
        autor: params.autor,
        categoria: 'DOCUMENTAL',
        texto: params.nota,
      },
    ],
    creadoEn: nowIso,
    actualizadoEn: nowIso,
  };
}

app.post('/api/animals/reserve-plazas', async (req: AuthenticatedRequest, res) => {
  try {
    const {
      campana,
      tipo,
      propietario,
      prefix: requestedPrefix,
      startNumber: requestedStart,
      count: requestedCount,
    } = req.body || {};

    const cleanCampana = String(campana || '').trim();
    const cleanTipo = tipo === 'BOVINO' ? 'BOVINO' : 'EQUINO';
    const cleanPropietario = String(propietario || '').trim().toUpperCase();
    const count = parseInt(String(requestedCount ?? 1), 10);

    if (!cleanCampana) return res.status(400).json({ error: 'La campaña es obligatoria' });
    if (!cleanPropietario) return res.status(400).json({ error: 'El propietario es obligatorio' });
    if (Number.isNaN(count) || count < 1 || count > 100) {
      return res.status(400).json({ error: 'La cantidad de plazas debe estar entre 1 y 100' });
    }

    const prefix = String(requestedPrefix || (cleanTipo === 'BOVINO' ? 'HIN' : 'HI'))
      .trim()
      .toUpperCase();
    const existing = await dataAdapter.getAnimals(cleanCampana);
    const occupiedSet = new Set(
      existing.map((a) => (a.plazaNumero || '').trim().toUpperCase()).filter(Boolean)
    );

    let maxNum = 0;
    let maxPadLen = 3;
    for (const a of existing) {
      const parsed = parseServerPlazaCode(a.plazaNumero);
      if (parsed && parsed.prefix === prefix) {
        if (parsed.num > maxNum) maxNum = parsed.num;
        if (parsed.padLen > maxPadLen) maxPadLen = parsed.padLen;
      }
    }

    const startNumber =
      requestedStart !== undefined && requestedStart !== null && Number(requestedStart) >= 1
        ? parseInt(String(requestedStart), 10)
        : maxNum + 1;

    const targetCodes: string[] = [];
    for (let i = 0; i < count; i++) {
      const code = formatServerPlazaCode(prefix, startNumber + i, maxPadLen);
      if (occupiedSet.has(code)) {
        return res.status(409).json({
          error: `La plaza ${code} ya existe en la campaña ${cleanCampana}. Elige otro número inicial o libera primero esa plaza.`,
        });
      }
      targetCodes.push(code);
    }

    const autor = req.user?.username || 'Administrador';
    const baseTs = Date.now();
    const reserved: Animal[] = [];
    for (let i = 0; i < targetCodes.length; i++) {
      const code = targetCodes[i];
      const slot = buildReservedPlazaAnimal({
        id: `vacante-${baseTs}-${i}-${code.toLowerCase()}`,
        tipo: cleanTipo,
        campana: cleanCampana,
        plazaNumero: code,
        propietario: cleanPropietario,
        autor,
        nota: `Plaza ${code} reservada libre a nombre de ${cleanPropietario}.`,
      });
      const saved = await dataAdapter.saveAnimal(slot);
      reserved.push(saved);
    }

    await auditLog(req, 'RESERVA_PLAZAS', 'ANIMAL', `${targetCodes[0]}..${targetCodes[targetCodes.length - 1]}`, {
      campana: cleanCampana,
      tipo: cleanTipo,
      propietario: cleanPropietario,
      cantidad: count,
      plazas: targetCodes,
    });

    res.status(201).json({ success: true, reserved });
  } catch (error: any) {
    console.error('Error en POST /api/animals/reserve-plazas:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/animals/reorder-plazas', async (req: AuthenticatedRequest, res) => {
  try {
    const {
      mode,
      campana,
      tipo,
      prefix: requestedPrefix,
      targetNumber: rawTarget,
      propietario,
      reserveSlot = true,
      stopAtNumber: rawStopAt,
    } = req.body || {};

    const cleanMode = mode === 'CLOSE' ? 'CLOSE' : mode === 'OPEN' ? 'OPEN' : null;
    const cleanCampana = String(campana || '').trim();
    const cleanTipo = tipo === 'BOVINO' ? 'BOVINO' : 'EQUINO';
    const targetNumber = parseInt(String(rawTarget), 10);
    const stopAtNumber =
      rawStopAt !== undefined && rawStopAt !== null && String(rawStopAt).trim() !== ''
        ? parseInt(String(rawStopAt), 10)
        : null;

    if (!cleanMode) return res.status(400).json({ error: 'Modo inválido (use OPEN o CLOSE)' });
    if (!cleanCampana) return res.status(400).json({ error: 'La campaña es obligatoria' });
    if (Number.isNaN(targetNumber) || targetNumber < 1) {
      return res.status(400).json({ error: 'El número de plaza indicado no es válido' });
    }

    const prefix = String(requestedPrefix || (cleanTipo === 'BOVINO' ? 'HIN' : 'HI'))
      .trim()
      .toUpperCase();
    const allAnimals = await dataAdapter.getAnimals(cleanCampana);
    const samePrefix = allAnimals
      .map((animal) => ({
        animal,
        parsed: parseServerPlazaCode(animal.plazaNumero),
      }))
      .filter((item): item is { animal: Animal; parsed: { prefix: string; num: number; padLen: number } } =>
        Boolean(item.parsed && item.parsed.prefix === prefix)
      );

    const autor = req.user?.username || 'Administrador';
    const todayStr = getTodayDDMMYYYY();

    if (cleanMode === 'OPEN') {
      const cleanPropietario = String(propietario || '').trim().toUpperCase();
      if (reserveSlot && !cleanPropietario) {
        return res.status(400).json({ error: 'Debe indicar el propietario al reservar el hueco' });
      }

      let vacantToConsume: Animal | null = null;
      if (stopAtNumber !== null) {
        if (stopAtNumber <= targetNumber) {
          return res.status(400).json({ error: 'La plaza límite debe ser posterior al hueco inicial.' });
        }
        const atLimit = samePrefix.find((x) => x.parsed.num === stopAtNumber);
        if (atLimit) {
          const isVacant = Boolean(
            atLimit.animal.esPlazaVacante || atLimit.animal.estadoPresencia === 'PLAZA_VACANTE'
          );
          if (!isVacant) {
            return res.status(409).json({
              error: `La plaza ${formatServerPlazaCode(prefix, stopAtNumber)} está ocupada y no puede usarse como tope libre.`,
            });
          }
          vacantToConsume = atLimit.animal;
        }
      }

      const toShift = samePrefix
        .filter((x) => x.parsed.num >= targetNumber && (stopAtNumber === null || x.parsed.num < stopAtNumber))
        .sort((a, b) => b.parsed.num - a.parsed.num);

      if (vacantToConsume) {
        await dataAdapter.deleteAnimal(vacantToConsume.id);
      }

      const updates = toShift.map(({ animal, parsed }) => {
        const nextPlaza = formatServerPlazaCode(prefix, parsed.num + 1, parsed.padLen);
        return {
          id: animal.id,
          plazaNumero: nextPlaza,
          anotaciones: [
            ...(animal.anotaciones || []),
            {
              id: `ant-${Date.now()}-${parsed.num}`,
              fecha: todayStr,
              autor,
              categoria: 'DOCUMENTAL',
              texto: `Reordenación correlativa (+1): pasa de ${animal.plazaNumero} a ${nextPlaza} al abrir hueco en ${formatServerPlazaCode(prefix, targetNumber, parsed.padLen)}.`,
            },
          ],
        };
      });

      if (updates.length > 0) {
        await dataAdapter.updateAnimalPlazasBatch(updates);
      }

      const maxPad = samePrefix.reduce((acc, x) => Math.max(acc, x.parsed.padLen), 3);
      const openedCode = formatServerPlazaCode(prefix, targetNumber, maxPad);
      let createdSlot: Animal | null = null;

      if (reserveSlot) {
        createdSlot = await dataAdapter.saveAnimal(
          buildReservedPlazaAnimal({
            id: `vacante-${Date.now()}-${openedCode.toLowerCase()}`,
            tipo: cleanTipo,
            campana: cleanCampana,
            plazaNumero: openedCode,
            propietario: cleanPropietario,
            autor,
            nota: `Hueco abierto correlativamente en ${openedCode} para ${cleanPropietario}.`,
          })
        );
      }

      await auditLog(req, 'ABRIR_HUECO_PLAZA', 'ANIMAL', openedCode, {
        campana: cleanCampana,
        tipo: cleanTipo,
        plazaAbierta: openedCode,
        desplazados: updates.length,
        reservada: Boolean(createdSlot),
      });

      return res.json({
        success: true,
        mode: 'OPEN',
        targetPlaza: openedCode,
        shiftedCount: updates.length,
        createdSlot,
      });
    }

    // Modo CLOSE: cerrar hueco en targetNumber bajando -1 los posteriores
    const maxPad = samePrefix.reduce((acc, x) => Math.max(acc, x.parsed.padLen), 3);
    const closedCode = formatServerPlazaCode(prefix, targetNumber, maxPad);
    const atTarget = samePrefix.find((x) => x.parsed.num === targetNumber);

    if (atTarget && !atTarget.animal.esPlazaVacante && atTarget.animal.estadoPresencia !== 'PLAZA_VACANTE') {
      const occupantLabel = atTarget.animal.nombreAnimal || atTarget.animal.identificacion1 || atTarget.animal.id;
      return res.status(409).json({
        error: `No se puede cerrar la plaza ${closedCode} porque está ocupada por "${occupantLabel}". Elimina o reubica ese animal antes.`,
      });
    }

    if (stopAtNumber !== null && stopAtNumber <= targetNumber) {
      return res.status(400).json({ error: 'La plaza límite debe ser posterior al hueco a cerrar.' });
    }

    const toShiftDown = samePrefix
      .filter((x) => x.parsed.num > targetNumber && (stopAtNumber === null || x.parsed.num <= stopAtNumber))
      .sort((a, b) => a.parsed.num - b.parsed.num);

    const shiftingIds = new Set(toShiftDown.map((x) => x.animal.id));
    if (atTarget) shiftingIds.add(atTarget.animal.id);

    const collision = toShiftDown.find((item) => {
      const destCode = formatServerPlazaCode(prefix, item.parsed.num - 1, item.parsed.padLen);
      return samePrefix.some(
        (other) => !shiftingIds.has(other.animal.id) && (other.animal.plazaNumero || '').trim().toUpperCase() === destCode
      );
    });

    if (collision) {
      const destCode = formatServerPlazaCode(prefix, collision.parsed.num - 1, collision.parsed.padLen);
      return res.status(409).json({
        error: `Conflicto al compactar: la plaza de destino ${destCode} ya está ocupada fuera del rango seleccionado.`,
      });
    }

    if (atTarget) {
      await dataAdapter.deleteAnimal(atTarget.animal.id);
    }

    const downUpdates = toShiftDown.map(({ animal, parsed }) => {
      const nextPlaza = formatServerPlazaCode(prefix, parsed.num - 1, parsed.padLen);
      return {
        id: animal.id,
        plazaNumero: nextPlaza,
        anotaciones: [
          ...(animal.anotaciones || []),
          {
            id: `ant-${Date.now()}-${parsed.num}`,
            fecha: todayStr,
            autor,
            categoria: 'DOCUMENTAL',
            texto: `Reordenación correlativa (-1): pasa de ${animal.plazaNumero} a ${nextPlaza} al cerrar el hueco ${closedCode}.`,
          },
        ],
      };
    });

    if (downUpdates.length > 0) {
      await dataAdapter.updateAnimalPlazasBatch(downUpdates);
    }

    await auditLog(req, 'CERRAR_HUECO_PLAZA', 'ANIMAL', closedCode, {
      campana: cleanCampana,
      tipo: cleanTipo,
      huecoCerrado: closedCode,
      desplazados: downUpdates.length,
    });

    res.json({
      success: true,
      mode: 'CLOSE',
      targetPlaza: closedCode,
      shiftedCount: downUpdates.length,
    });
  } catch (error: any) {
    console.error('Error en POST /api/animals/reorder-plazas:', error);
    res.status(500).json({ error: error.message });
  }
});

// Documentos y anotaciones compartidos (animales y sementales)
function registerEntityDocAndNoteRoutes<
  T extends {
    id: string;
    plazaNumero?: string;
    documentos?: AnimalDocument[];
    anotaciones?: Annotation[];
  }
>(
  basePath: string,
  notFoundMsg: string,
  getById: (id: string) => Promise<T | null>,
  saveEntity: (entity: T) => Promise<T>
) {
  app.post(`${basePath}/:id/documents/presign`, async (req: AuthenticatedRequest, res) => {
    try {
      const entityId = sanitizeStorageSegment(req.params.id);
      const { filename, contentType, size } = req.body || {};

      if (!entityId) return res.status(400).json({ error: 'Identificador inválido' });
      if (!filename || typeof filename !== 'string') {
        return res.status(400).json({ error: 'El nombre de archivo es obligatorio' });
      }
      if (!ALLOWED_DOC_MIME_TYPES.has(contentType)) {
        return res.status(400).json({ error: 'Sólo se permiten PDF, JPG y PNG' });
      }
      if (typeof size === 'number' && size > MAX_DOC_SIZE_BYTES) {
        return res.status(400).json({ error: 'El archivo excede el límite máximo permitido de 25 MB' });
      }

      const cleanName = sanitizeStorageSegment(path.basename(filename)) || 'documento';
      const storageFilename = `${entityId}_${Date.now()}_${cleanName}`;
      const uploadUrl = await dataAdapter.getPresignedUploadUrl(storageFilename, contentType, 300);

      res.json({
        uploadUrl,
        storageFilename,
        contentType,
        expiresIn: 300,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post(`${basePath}/:id/documents/confirm`, async (req: AuthenticatedRequest, res) => {
    try {
      const rawId = req.params.id;
      const safeId = sanitizeStorageSegment(rawId);
      const { storageFilename, originalName, contentType, size, tipo, nombre, attachToAnimal } = req.body || {};

      if (!storageFilename || typeof storageFilename !== 'string') {
        return res.status(400).json({ error: 'Falta storageFilename' });
      }
      const safeFilename = path.basename(storageFilename);
      if (!safeFilename.startsWith(`${safeId}_`)) {
        return res.status(400).json({ error: 'Nombre de archivo no válido para este registro' });
      }
      if (!ALLOWED_DOC_MIME_TYPES.has(contentType)) {
        return res.status(400).json({ error: 'Tipo de archivo no permitido' });
      }

      const actualSize = await verifyUploadedR2Signature(safeFilename, contentType, MAX_DOC_SIZE_BYTES);

      const newDoc: AnimalDocument = {
        id: `doc-${Date.now()}`,
        nombre: (typeof nombre === 'string' && nombre.trim()) || originalName || safeFilename,
        tipo: tipo || 'OTRO',
        fechaSubida: getTodayDDMMYYYY(),
        tamano: formatFileSize(actualSize),
        url: `/uploads/documents/${safeFilename}`,
      };

      let savedEntity: T | null = null;
      if (attachToAnimal !== false) {
        const entity = await getById(rawId);
        if (entity) {
          entity.documentos = [...(entity.documentos || []), newDoc];
          savedEntity = await saveEntity(entity);
          await auditLog(req, 'ALTA', 'DOCUMENTO', newDoc.id, {
            animalId: rawId,
            plaza: entity.plazaNumero,
            documento: newDoc.nombre,
            tipo: newDoc.tipo,
          });
        }
      }

      res.status(201).json({
        success: true,
        document: newDoc,
        animal: savedEntity,
        entity: savedEntity,
      });
    } catch (error: any) {
      res.status(error.message?.includes('formato') ? 400 : 500).json({ error: error.message });
    }
  });

  app.post(`${basePath}/:id/documents`, uploadMemory.single('file'), async (req: AuthenticatedRequest, res) => {
    try {
      const rawId = req.params.id;
      const file = req.file;
      const { tipo, nombre } = req.body;

      if (!file) return res.status(400).json({ error: 'No se ha subido ningún archivo' });
      if (!hasValidSignature(file.buffer, file.mimetype)) {
        return res.status(400).json({ error: 'El contenido del archivo no coincide con un PDF, JPG o PNG válido' });
      }

      const entity = await getById(rawId);
      if (!entity) return res.status(404).json({ error: notFoundMsg });

      const cleanName = sanitizeStorageSegment(file.originalname);
      const storageFilename = `${sanitizeStorageSegment(rawId)}_${Date.now()}_${cleanName}`;

      await dataAdapter.uploadDocument(storageFilename, file.buffer, file.mimetype);

      const newDoc: AnimalDocument = {
        id: `doc-${Date.now()}`,
        nombre: nombre || file.originalname,
        tipo: tipo || 'OTRO',
        fechaSubida: getTodayDDMMYYYY(),
        tamano: formatFileSize(file.size),
        url: `/uploads/documents/${storageFilename}`,
      };

      entity.documentos = [...(entity.documentos || []), newDoc];
      const saved = await saveEntity(entity);

      await auditLog(req, 'ALTA', 'DOCUMENTO', newDoc.id, {
        animalId: rawId,
        plaza: entity.plazaNumero,
        documento: newDoc.nombre,
        tipo: newDoc.tipo,
      });

      res.status(201).json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete(`${basePath}/:id/documents/:docId`, async (req: AuthenticatedRequest, res) => {
    try {
      const { id: rawId, docId } = req.params;
      const entity = await getById(rawId);
      if (!entity) return res.status(404).json({ error: notFoundMsg });

      const doc = (entity.documentos || []).find((d) => d.id === docId);
      if (doc && isEntradaLinkedDocument(doc)) {
        return res.status(400).json({
          error:
            'No se puede eliminar desde la ficha del animal un documento subido desde Permisos de Entrada. Debe retirarlo desde la solicitud correspondiente en el módulo de Entradas.',
        });
      }

      entity.documentos = (entity.documentos || []).filter((d) => d.id !== docId);
      const saved = await saveEntity(entity);

      if (doc?.url) {
        const filename = path.basename(doc.url.split('?')[0]);
        if (filename && !filename.startsWith('guia_')) {
          const refOpt =
            basePath === '/api/stallions'
              ? { excludeStallionId: rawId }
              : { excludeAnimalId: rawId };
          await dataAdapter.deleteDocumentIfUnreferenced(filename, refOpt);
        }
      }

      await auditLog(req, 'BAJA', 'DOCUMENTO', docId, { animalId: rawId, documento: doc?.nombre });
      res.json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post(`${basePath}/:id/annotations`, async (req: AuthenticatedRequest, res) => {
    try {
      const rawId = req.params.id;
      const { categoria, texto } = req.body;
      if (!texto || !texto.trim()) return res.status(400).json({ error: 'El texto es obligatorio' });

      const entity = await getById(rawId);
      if (!entity) return res.status(404).json({ error: notFoundMsg });

      const newAnnotation: Annotation = {
        id: `ant-${Date.now()}`,
        fecha: new Date().toISOString().slice(0, 10),
        autor: req.user?.username || 'Administrador',
        categoria: categoria || 'OTROS',
        texto: texto.trim(),
      };

      entity.anotaciones = [...(entity.anotaciones || []), newAnnotation];
      const saved = await saveEntity(entity);

      await auditLog(req, 'ALTA', 'ANOTACION', newAnnotation.id, { animalId: rawId, categoria });
      res.status(201).json(saved);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
}

registerEntityDocAndNoteRoutes<Animal>(
  '/api/animals',
  'Animal no encontrado',
  (id) => dataAdapter.getAnimalById(id),
  (animal) => dataAdapter.saveAnimal(animal)
);

registerEntityDocAndNoteRoutes<Stallion>(
  '/api/stallions',
  'Semental no encontrado',
  (id) => dataAdapter.getStallionById(id),
  (stallion) => dataAdapter.saveStallion(stallion)
);

app.delete('/api/uploads/documents/:filename', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const safeFilename = path.basename(req.params.filename);
    if (!safeFilename) return res.status(400).json({ error: 'Nombre de archivo inválido' });
    await dataAdapter.deleteDocumentIfUnreferenced(safeFilename);
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Presign para documento compartido multi-animal (1 único objeto en R2 para N fichas)
app.post('/api/documents/shared/presign', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { filename, contentType, size } = req.body || {};
    if (!filename || typeof filename !== 'string') {
      return res.status(400).json({ error: 'El nombre de archivo es obligatorio' });
    }
    if (!ALLOWED_DOC_MIME_TYPES.has(contentType)) {
      return res.status(400).json({ error: 'Sólo se permiten PDF, JPG y PNG' });
    }
    if (typeof size === 'number' && size > MAX_DOC_SIZE_BYTES) {
      return res.status(400).json({ error: 'El archivo excede el límite máximo permitido de 25 MB' });
    }

    const cleanName = sanitizeStorageSegment(path.basename(filename)) || 'documento';
    const storageFilename = `shared_${Date.now()}_${cleanName}`;
    const uploadUrl = await dataAdapter.getPresignedUploadUrl(storageFilename, contentType, 300);

    res.json({
      uploadUrl,
      storageFilename,
      contentType,
      expiresIn: 300,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Adjunta un archivo compartido (recién subido a R2 o ya existente en otra ficha) a múltiples animales/sementales
app.post('/api/documents/shared/attach', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const {
      storageFilename,
      originalName,
      contentType,
      size,
      tipo,
      nombre,
      existingDoc,
      targetAnimalIds = [],
      targetStallionIds = [],
    } = req.body || {};

    const cleanAnimalIds = Array.from(
      new Set((Array.isArray(targetAnimalIds) ? targetAnimalIds : []).map((id) => String(id || '').trim()).filter(Boolean))
    );
    const cleanStallionIds = Array.from(
      new Set((Array.isArray(targetStallionIds) ? targetStallionIds : []).map((id) => String(id || '').trim()).filter(Boolean))
    );

    if (cleanAnimalIds.length === 0 && cleanStallionIds.length === 0) {
      return res.status(400).json({ error: 'Debe seleccionar al menos un animal o semental de destino.' });
    }

    let baseDoc: Omit<AnimalDocument, 'id'>;

    if (existingDoc && typeof existingDoc === 'object' && typeof existingDoc.url === 'string') {
      const cleanUrl = existingDoc.url.split('?')[0].trim();
      if (!cleanUrl.startsWith('/uploads/documents/')) {
        return res.status(400).json({ error: 'La URL del documento existente no es válida.' });
      }
      baseDoc = {
        nombre: String(existingDoc.nombre || 'Documento compartido').trim(),
        tipo: (existingDoc.tipo || 'OTRO') as AnimalDocument['tipo'],
        fechaSubida: String(existingDoc.fechaSubida || getTodayDDMMYYYY()),
        tamano: String(existingDoc.tamano || '-'),
        url: cleanUrl,
      };
    } else {
      if (!storageFilename || typeof storageFilename !== 'string') {
        return res.status(400).json({ error: 'Falta storageFilename o existingDoc' });
      }
      const safeFilename = path.basename(storageFilename);
      if (!safeFilename.startsWith('shared_')) {
        return res.status(400).json({ error: 'Nombre de archivo compartido no válido' });
      }
      if (!ALLOWED_DOC_MIME_TYPES.has(contentType)) {
        return res.status(400).json({ error: 'Tipo de archivo no permitido' });
      }

      const actualSize = await verifyUploadedR2Signature(safeFilename, contentType, MAX_DOC_SIZE_BYTES);

      baseDoc = {
        nombre: (typeof nombre === 'string' && nombre.trim()) || originalName || safeFilename,
        tipo: (tipo || 'OTRO') as AnimalDocument['tipo'],
        fechaSubida: getTodayDDMMYYYY(),
        tamano: formatFileSize(actualSize),
        url: `/uploads/documents/${safeFilename}`,
      };
    }

    const normalizeUrl = (u?: string) => (u || '').split('?')[0].trim();
    const targetUrl = normalizeUrl(baseDoc.url);

    const updatedAnimals: Animal[] = [];
    const updatedStallions: Stallion[] = [];
    let attachedCount = 0;
    let skippedCount = 0;
    const baseTs = Date.now();

    for (let i = 0; i < cleanAnimalIds.length; i++) {
      const animal = await dataAdapter.getAnimalById(cleanAnimalIds[i]);
      if (!animal) continue;
      if ((animal.documentos || []).some((d) => normalizeUrl(d.url) === targetUrl)) {
        skippedCount++;
        continue;
      }
      const newDoc: AnimalDocument = {
        ...baseDoc,
        id: `doc-${baseTs}-a${i}`,
      };
      animal.documentos = [newDoc, ...(animal.documentos || [])];
      const saved = await dataAdapter.saveAnimal(animal);
      updatedAnimals.push(saved);
      attachedCount++;
    }

    for (let i = 0; i < cleanStallionIds.length; i++) {
      const stallion = await dataAdapter.getStallionById(cleanStallionIds[i]);
      if (!stallion) continue;
      if ((stallion.documentos || []).some((d) => normalizeUrl(d.url) === targetUrl)) {
        skippedCount++;
        continue;
      }
      const newDoc: AnimalDocument = {
        ...baseDoc,
        id: `doc-${baseTs}-s${i}`,
      };
      stallion.documentos = [newDoc, ...(stallion.documentos || [])];
      const saved = await dataAdapter.saveStallion(stallion);
      updatedStallions.push(saved);
      attachedCount++;
    }

    await auditLog(req, 'ALTA', 'DOCUMENTO_COMPARTIDO', targetUrl, {
      documento: baseDoc.nombre,
      tipo: baseDoc.tipo,
      animalesVinculados: updatedAnimals.map((a) => a.plazaNumero || a.id),
      sementalesVinculados: updatedStallions.map((s) => s.plazaNumero || s.id),
      omitidosPorDuplicado: skippedCount,
    });

    res.status(201).json({
      success: true,
      attachedCount,
      skippedCount,
      document: { ...baseDoc, id: `doc-${baseTs}` },
      updatedAnimals,
      updatedStallions,
    });
  } catch (error: any) {
    res.status(error.message?.includes('formato') ? 400 : 500).json({ error: error.message });
  }
});

// Servicio seguro y autenticado de documentos desde Cloudflare R2 (vía Presigned GET URL)
const handleDocumentDownload = async (req: AuthenticatedRequest, res: any) => {
  try {
    const { filename } = req.params;
    const safeFilename = path.basename(filename);
    const meta = await dataAdapter.headDocument(safeFilename);

    if (meta) {
      const wantsDownload = req.query.download === '1' || req.query.download === 'true';
      const requestedName =
        typeof req.query.name === 'string' && req.query.name.trim()
          ? path.basename(req.query.name.trim())
          : safeFilename;
      const contentType = meta.contentType || inferMimeTypeFromFilename(safeFilename);

      const presignedUrl = await dataAdapter.getPresignedDownloadUrl(safeFilename, {
        expiresIn: 600,
        contentType,
        downloadFilename: wantsDownload ? requestedName : undefined,
      });

      if (req.query.mode === 'url') {
        return res.json({ url: presignedUrl, contentType, size: meta.contentLength });
      }
      return res.redirect(302, presignedUrl);
    }

    // Fallback a almacenamiento local si existiera un archivo previo en disco
    const localPath = path.resolve(process.cwd(), 'uploads', 'documents', safeFilename);
    if (fs.existsSync(localPath)) {
      res.setHeader('Content-Type', inferMimeTypeFromFilename(safeFilename));
      res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
      return res.sendFile(localPath);
    }

    return res.status(404).send('Documento no encontrado');
  } catch (err: any) {
    console.error('Error recuperando documento de R2:', err);
    res.status(500).send('Error recuperando documento');
  }
};

app.get('/uploads/documents/:filename', requireActiveAuth, handleDocumentDownload);
app.get('/api/uploads/documents/:filename', requireActiveAuth, handleDocumentDownload);

// ==========================================
// 4. GANADEROS (OWNERS) Y ASOCIACIONES
// ==========================================
app.get('/api/owners', async (req, res) => {
  try {
    const { campana } = req.query as { campana?: string };
    const owners = await dataAdapter.getOwners(campana);
    res.json(owners);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/owners', async (req: AuthenticatedRequest, res) => {
  try {
    const o: Owner = req.body;
    o.id = o.id || `own-${Date.now()}`;
    const saved = await dataAdapter.saveOwner(o);
    await auditLog(req, 'ALTA', 'GANADERO', saved.id, { nombre: saved.nombreCompleto, dni: saved.dniCif });
    res.status(201).json(saved);
  } catch (error: any) {
    res.status(error.statusCode || 500).json({ error: error.message });
  }
});

app.put('/api/owners/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const o: Owner = req.body;
    o.id = req.params.id;
    const saved = await dataAdapter.saveOwner(o);
    await auditLog(req, 'MODIFICACION', 'GANADERO', saved.id, { nombre: saved.nombreCompleto });
    res.json(saved);
  } catch (error: any) {
    res.status(error.statusCode || 500).json({ error: error.message });
  }
});

app.delete('/api/owners/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const { reassignAnimalesTo } = (req.body || {}) as { reassignAnimalesTo?: string };
    const result = await dataAdapter.deleteOwner(req.params.id, reassignAnimalesTo);
    await auditLog(req, 'BAJA', 'GANADERO', req.params.id, {
      nombre: result.deletedOwner.nombreCompleto,
      campana: result.deletedOwner.campana,
      animalesReasignados: result.reassignedCount,
      nuevoPropietario: reassignAnimalesTo || null,
    });
    res.json({ success: true, id: req.params.id, reassignedCount: result.reassignedCount });
  } catch (error: any) {
    res.status(error.statusCode || 500).json({ error: error.message });
  }
});

app.get('/api/associations', async (_req, res) => {
  try {
    const associations = await dataAdapter.getAssociations();
    res.json(associations);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/associations', async (req: AuthenticatedRequest, res) => {
  try {
    const a: Association = req.body;
    a.id = a.id || `asc-${Date.now()}`;
    const saved = await dataAdapter.saveAssociation(a);
    await auditLog(req, 'ALTA', 'ASOCIACION', saved.id, { nombre: saved.nombre, cif: saved.cif });
    res.status(201).json(saved);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/associations/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const a: Association = req.body;
    a.id = req.params.id;
    const saved = await dataAdapter.saveAssociation(a);
    await auditLog(req, 'MODIFICACION', 'ASOCIACION', saved.id, { nombre: saved.nombre });
    res.json(saved);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/associations/:id', async (req: AuthenticatedRequest, res) => {
  try {
    await dataAdapter.deleteAssociation(req.params.id);
    await auditLog(req, 'BAJA', 'ASOCIACION', req.params.id, {});
    res.json({ success: true, id: req.params.id });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 5. SEMENTALES
// ==========================================
app.get('/api/stallions', async (req, res) => {
  try {
    const { campana } = req.query as { campana?: string };
    const stallions = await dataAdapter.getStallions(campana);
    res.json(stallions);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/stallions', async (req: AuthenticatedRequest, res) => {
  try {
    const s: Stallion = req.body;
    s.id = s.id || `stl-${Date.now()}`;
    const saved = await dataAdapter.saveStallion(s);
    await auditLog(req, 'ALTA', 'SEMENTAL', saved.id, { nombre: saved.nombre, propietario: saved.propietario });
    res.status(201).json(saved);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/stallions/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const s: Stallion = req.body;
    s.id = req.params.id;
    const saved = await dataAdapter.saveStallion(s);
    await auditLog(req, 'MODIFICACION', 'SEMENTAL', saved.id, { nombre: saved.nombre });
    res.json(saved);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/stallions/:id', async (req: AuthenticatedRequest, res) => {
  try {
    await dataAdapter.deleteStallion(req.params.id);
    await auditLog(req, 'BAJA', 'SEMENTAL', req.params.id, {});
    res.json({ success: true, id: req.params.id });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 6. MOVIMIENTOS
// ==========================================
app.get('/api/movements', async (req, res) => {
  try {
    const { campana } = req.query as { campana?: string };
    const movements = await dataAdapter.getMovements(campana);
    res.json(movements);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

type MovementTarget =
  | { kind: 'ANIMAL'; animal: Animal }
  | { kind: 'STALLION'; stallion: Stallion };

async function resolveMovementTarget(id: string): Promise<MovementTarget | null> {
  const animal = await dataAdapter.getAnimalById(id);
  if (animal) return { kind: 'ANIMAL', animal };
  const stallion = await dataAdapter.getStallionById(id);
  if (stallion) return { kind: 'STALLION', stallion };
  return null;
}

async function getTargetMovementsSorted(target: MovementTarget): Promise<Movement[]> {
  const allMovements = await dataAdapter.getMovements();
  const targetId = target.kind === 'ANIMAL' ? target.animal.id : target.stallion.id;
  const chip = (
    target.kind === 'ANIMAL' ? target.animal.identificacion1 : target.stallion.identificacionChip
  )
    ?.trim()
    .toUpperCase() || '';

  return allMovements
    .filter((m) => {
      if (m.animalId === targetId) return true;
      if (chip && m.identificacion1 && m.identificacion1.trim().toUpperCase() === chip) return true;
      return false;
    })
    .sort((a, b) => {
      const dateA = new Date(a.fecha).getTime();
      const dateB = new Date(b.fecha).getTime();
      if (dateB !== dateA) return dateB - dateA;
      return (b.id || '').localeCompare(a.id || '');
    });
}

function applyLatestMovementToTarget(target: MovementTarget, latestMovement?: Movement) {
  if (target.kind === 'ANIMAL') {
    const animal = target.animal;
    if (!latestMovement) {
      animal.estadoPresencia = 'DENTRO';
      animal.fechaSalidaMarisma = undefined;
      animal.esPlazaVacante = false;
      return;
    }
    if (latestMovement.tipoMovimiento === 'SALIDA') {
      animal.estadoPresencia = 'FUERA';
      animal.fechaSalidaMarisma = latestMovement.fecha;
      animal.esPlazaVacante = Boolean(latestMovement.liberarPlaza);
    } else {
      animal.estadoPresencia = 'DENTRO';
      animal.fechaEntradaMarisma = latestMovement.fecha;
      animal.fechaSalidaMarisma = undefined;
      animal.esPlazaVacante = false;
    }
    return;
  }

  const stallion = target.stallion;
  if (!latestMovement) {
    stallion.estadoPresencia = 'DENTRO';
    stallion.fechaSalidaMarisma = undefined;
    return;
  }
  if (latestMovement.tipoMovimiento === 'SALIDA') {
    stallion.estadoPresencia = 'FUERA';
    stallion.fechaSalidaMarisma = latestMovement.fecha;
  } else {
    stallion.estadoPresencia = 'DENTRO';
    stallion.fechaEntradaMarisma = latestMovement.fecha;
    stallion.fechaSalidaMarisma = undefined;
  }
}

app.post('/api/movements', async (req: AuthenticatedRequest, res) => {
  try {
    const m: Movement = req.body;
    m.id = m.id || `mov-${Date.now()}`;

    const target = await resolveMovementTarget(m.animalId);
    if (!target) return res.status(404).json({ error: 'El animal o semental indicado no existe' });

    if (target.kind === 'ANIMAL') {
      if (m.tipoAnimal === 'BOVINO') m.nombreAnimal = '';
      m.campana = target.animal.campana;
      m.identificacion1 = target.animal.identificacion1;
    } else {
      m.campana = target.stallion.campana;
      m.identificacion1 = target.stallion.identificacionChip;
      m.tipoAnimal = target.stallion.tipo;
      m.plazaNumero = target.stallion.plazaNumero || m.plazaNumero || '';
      m.nombreAnimal = target.stallion.nombre;
      m.liberarPlaza = false;
    }

    const savedMovement = await dataAdapter.saveMovement(m);

    applyLatestMovementToTarget(target, savedMovement);
    if (target.kind === 'ANIMAL') {
      await dataAdapter.saveAnimal(target.animal);
    } else {
      await dataAdapter.saveStallion(target.stallion);
    }

    await auditLog(req, 'MOVIMIENTO', 'MOVIMIENTO', savedMovement.id, {
      tipo: m.tipoMovimiento,
      animalId: m.animalId,
      plaza: m.plazaNumero,
      titular: m.propietario,
      motivo: m.motivo,
      guia: m.numeroGuia,
    });

    res.status(201).json(savedMovement);
  } catch (error: any) {
    console.error('Error en POST /api/movements:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/movements/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const existingMov = await dataAdapter.getMovementById(req.params.id);
    if (!existingMov) {
      return res.status(404).json({ error: 'Movimiento no encontrado' });
    }

    const target = await resolveMovementTarget(existingMov.animalId);
    if (!target) {
      return res.status(404).json({ error: 'El animal o semental asociado al movimiento no existe' });
    }

    const entityMovements = await getTargetMovementsSorted(target);
    if (entityMovements[0]?.id !== existingMov.id) {
      return res.status(400).json({
        error: 'Solo se puede editar el último movimiento registrado de este ejemplar para mantener la coherencia del historial.',
      });
    }

    const incoming: Partial<Movement> = req.body || {};
    const nextTipo = incoming.tipoMovimiento || existingMov.tipoMovimiento;
    const nextLiberar =
      target.kind === 'ANIMAL' && nextTipo === 'SALIDA' ? Boolean(incoming.liberarPlaza) : false;

    if (
      target.kind === 'ANIMAL' &&
      existingMov.liberarPlaza &&
      (!nextLiberar || nextTipo === 'ENTRADA')
    ) {
      const allAnimals = await dataAdapter.getAnimals();
      const targetCampana = existingMov.campana || target.animal.campana;
      const occupiedByOther = allAnimals.some(
        (a) =>
          a.id !== target.animal.id &&
          !a.esPlazaVacante &&
          a.campana === targetCampana &&
          a.plazaNumero === existingMov.plazaNumero
      );
      if (occupiedByOther) {
        return res.status(400).json({
          error: `No se puede revertir este movimiento porque la plaza ${existingMov.plazaNumero} ya ha sido reasignada a otro animal.`,
        });
      }
    }

    const targetCampana = target.kind === 'ANIMAL' ? target.animal.campana : target.stallion.campana;
    const targetChip =
      target.kind === 'ANIMAL' ? target.animal.identificacion1 : target.stallion.identificacionChip;

    const updatedMov: Movement = {
      ...existingMov,
      ...incoming,
      id: existingMov.id,
      animalId: existingMov.animalId,
      campana: existingMov.campana || targetCampana,
      identificacion1: existingMov.identificacion1 || targetChip,
      tipoMovimiento: nextTipo,
      liberarPlaza: nextLiberar,
    };

    const saved = await dataAdapter.saveMovement(updatedMov);
    applyLatestMovementToTarget(target, saved);
    if (target.kind === 'ANIMAL') {
      await dataAdapter.saveAnimal(target.animal);
    } else {
      await dataAdapter.saveStallion(target.stallion);
    }

    await auditLog(req, 'EDICION_MOVIMIENTO', 'MOVIMIENTO', saved.id, {
      tipo: saved.tipoMovimiento,
      plaza: saved.plazaNumero,
      animal: saved.nombreAnimal || saved.identificacion1,
      fecha: saved.fecha,
      motivo: saved.motivo,
    });

    res.json(saved);
  } catch (error: any) {
    console.error('Error en PUT /api/movements/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/movements/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const existingMov = await dataAdapter.getMovementById(req.params.id);
    if (!existingMov) {
      return res.status(404).json({ error: 'Movimiento no encontrado' });
    }

    const target = await resolveMovementTarget(existingMov.animalId);
    if (!target) {
      return res.status(404).json({ error: 'El animal o semental asociado al movimiento no existe' });
    }

    const entityMovements = await getTargetMovementsSorted(target);
    if (entityMovements[0]?.id !== existingMov.id) {
      return res.status(400).json({
        error: 'Solo se puede eliminar el último movimiento registrado de este ejemplar para mantener la coherencia del historial.',
      });
    }

    if (target.kind === 'ANIMAL' && existingMov.liberarPlaza) {
      const allAnimals = await dataAdapter.getAnimals();
      const targetCampana = existingMov.campana || target.animal.campana;
      const occupiedByOther = allAnimals.some(
        (a) =>
          a.id !== target.animal.id &&
          !a.esPlazaVacante &&
          a.campana === targetCampana &&
          a.plazaNumero === existingMov.plazaNumero
      );
      if (occupiedByOther) {
        return res.status(400).json({
          error: `No se puede eliminar este movimiento porque la plaza ${existingMov.plazaNumero} ya ha sido reasignada a otro animal.`,
        });
      }
    }

    await dataAdapter.deleteMovement(existingMov.id);

    const remainingMovements = entityMovements.filter((m) => m.id !== existingMov.id);
    applyLatestMovementToTarget(target, remainingMovements[0]);
    if (target.kind === 'ANIMAL') {
      await dataAdapter.saveAnimal(target.animal);
    } else {
      await dataAdapter.saveStallion(target.stallion);
    }

    await auditLog(req, 'ELIMINACION_MOVIMIENTO', 'MOVIMIENTO', existingMov.id, {
      tipo: existingMov.tipoMovimiento,
      plaza: existingMov.plazaNumero,
      animal: existingMov.nombreAnimal || existingMov.identificacion1,
      fecha: existingMov.fecha,
    });

    res.json({ success: true, id: existingMov.id });
  } catch (error: any) {
    console.error('Error en DELETE /api/movements/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 7. CAMPAÑAS Y CONFIGURACIÓN
// ==========================================
app.get('/api/campaigns', async (_req, res) => {
  try {
    const campaigns = await dataAdapter.getCampaigns();
    res.json(campaigns);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/campaigns', async (req: AuthenticatedRequest, res) => {
  try {
    const { nombre, cloneFromCampaign, selectedOwners, selectedAnimals, setActiveImmediately } = req.body;
    if (!nombre || !nombre.trim()) return res.status(400).json({ error: 'El nombre es obligatorio' });

    const result = await dataAdapter.createCampaignWithMigration({
      nombre: nombre.trim(),
      cloneFromCampaign,
      selectedOwners,
      selectedAnimals,
      setActiveImmediately,
    });

    await auditLog(req, 'NUEVA_CAMPANA', 'CAMPANA', nombre.trim(), {
      origen: cloneFromCampaign || 'Nueva desde cero',
      totalAnimales: result.animalsCount,
      totalPropietarios: result.ownersCount,
    });

    res.status(201).json(result);
  } catch (error: any) {
    console.error('Error en POST /api/campaigns:', error);
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/campaigns/:nombre', async (req: AuthenticatedRequest, res) => {
  try {
    await dataAdapter.deleteCampaign(req.params.nombre);
    await auditLog(req, 'ELIMINAR_CAMPANA', 'CAMPANA', req.params.nombre, {});
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/campaigns/active', async (req: AuthenticatedRequest, res) => {
  try {
    const { campana } = req.body;
    if (!campana) return res.status(400).json({ error: 'Campaña no especificada' });
    await dataAdapter.setSetting('active_campaign', campana);
    await auditLog(req, 'MODIFICACION', 'CONFIGURACION', 'active_campaign', { campana });
    res.json({ success: true, activeCampaign: campana });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 8. AUTENTICACIÓN
// ==========================================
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

    res.json({ token, user: authUser });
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
    res.json({ token, user: authUser });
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
    res.json({ success: true, token: freshToken, message: 'Contraseña actualizada correctamente' });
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
      return res.status(201).json({ ...saved, token: freshToken });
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

// ==========================================
// 11. COPIAS DE SEGURIDAD (ADMIN)
// ==========================================
async function cleanupExpiredBackupObjects() {
  try {
    const tempBackups = await dataAdapter.listDocuments('_backups/');
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const expiredKeys = tempBackups
      .filter((item) => item.lastModified && item.lastModified.getTime() < cutoff)
      .map((item) => item.key);
    if (expiredKeys.length > 0) {
      await dataAdapter.deleteDocuments(expiredKeys);
    }
  } catch (err: any) {
    console.warn('[Backup] Error limpiando temporales en R2:', err.message);
  }
}

async function buildFullBackupZipBuffer(): Promise<{ buffer: Buffer; docsIncluded: number }> {
  const [animals, owners, movements, campaigns, stallions, users, audit, settings, r2Objects] =
    await Promise.all([
      dataAdapter.getAnimals(),
      dataAdapter.getOwners(),
      dataAdapter.getMovements(),
      dataAdapter.getCampaigns(),
      dataAdapter.getStallions(),
      dataAdapter.getUsers(),
      dataAdapter.getAuditLogs(),
      dataAdapter.getSettings(),
      dataAdapter.listDocuments().catch(() => []),
    ]);

  const safeSettings = { ...settings };
  delete safeSettings['entradas_smtp_pass'];
  delete safeSettings['piggan_ai_api_key'];

  const backupData = {
    exportDate: new Date().toISOString(),
    version: '1.1',
    database: 'Supabase Postgres + Cloudflare R2 Backup',
    data: {
      animals,
      owners,
      movements,
      campaigns,
      stallions,
      users,
      audit,
      settings: safeSettings,
    },
  };

  const zip = new JSZip();
  zip.file('database_export.json', JSON.stringify(backupData, null, 2));

  let docsIncluded = 0;
  for (const obj of r2Objects) {
    if (!obj.key || obj.key.startsWith('_backups/')) continue;
    const { data } = await dataAdapter.downloadDocument(obj.key);
    if (data) {
      zip.file(`documents/${path.basename(obj.key)}`, data);
      docsIncluded++;
    }
  }

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return { buffer, docsIncluded };
}

async function processBackupZipBuffer(buffer: Buffer, req: AuthenticatedRequest) {
  const MAX_ZIP_ENTRIES = 2000;
  const MAX_JSON_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB
  const MAX_TOTAL_UNCOMPRESSED_BYTES = 300 * 1024 * 1024; // 300 MB

  const zip = await JSZip.loadAsync(buffer);
  const allEntries = Object.entries(zip.files);
  if (allEntries.length > MAX_ZIP_ENTRIES) {
    throw new Error('El archivo ZIP contiene demasiadas entradas y supera el límite de seguridad.');
  }

  const exportFile = zip.file('database_export.json');
  if (!exportFile) {
    throw new Error('El archivo ZIP no contiene una copia de seguridad válida (database_export.json)');
  }

  const jsonBuffer = await exportFile.async('nodebuffer');
  if (jsonBuffer.length > MAX_JSON_UNCOMPRESSED_BYTES) {
    throw new Error('El archivo database_export.json supera el límite máximo permitido.');
  }
  let totalExtractedBytes = jsonBuffer.length;
  const parsed = JSON.parse(jsonBuffer.toString('utf8'));

  const { restoredCounts } = await dataAdapter.restoreFromBackupData(parsed.data);

  // Restaurar documentos si existen dentro de documents/
  let restoredDocs = 0;
  for (const [relativePath, zipEntry] of allEntries) {
    if (relativePath.startsWith('documents/') && !zipEntry.dir) {
      const docName = path.basename(relativePath);
      if (docName) {
        const docBuffer = await zipEntry.async('nodebuffer');
        if (docBuffer.length > MAX_DOC_SIZE_BYTES) {
          console.warn(`[SEGURIDAD] Archivo ${docName} en backup ZIP omitido por exceder el tamaño máximo.`);
          continue;
        }
        totalExtractedBytes += docBuffer.length;
        if (totalExtractedBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) {
          throw new Error('El contenido descomprimido del backup ZIP excede el límite máximo permitido.');
        }
        const mimeType = inferMimeTypeFromFilename(docName);
        if (!ALLOWED_DOC_MIME_TYPES.has(mimeType) || !hasValidSignature(docBuffer, mimeType)) {
          console.warn(`[SEGURIDAD] Archivo ${docName} en backup ZIP omitido por firma binaria no válida.`);
          continue;
        }
        await dataAdapter.uploadDocument(docName, docBuffer, mimeType);
        restoredDocs++;
      }
    }
  }

  await auditLog(req, 'RESTAURACION_BACKUP', 'SISTEMA', 'RESTORE_ZIP', {
    fechaCopia: parsed.exportDate,
    restaurados: restoredCounts,
    documentosRestaurados: restoredDocs,
  });

  return { restoredCounts, restoredDocs };
}

app.get('/api/admin/backup/stats', requireAdmin, async (_req, res) => {
  try {
    const [animals, owners, movements, campaigns, stallions, users, audit, r2Objects] = await Promise.all([
      dataAdapter.getAnimals(),
      dataAdapter.getOwners(),
      dataAdapter.getMovements(),
      dataAdapter.getCampaigns(),
      dataAdapter.getStallions(),
      dataAdapter.getUsers(),
      dataAdapter.getAuditLogs(),
      dataAdapter.listDocuments().catch(() => []),
    ]);

    const realObjects = r2Objects.filter((o) => !o.key.startsWith('_backups/'));
    const r2TotalBytes = realObjects.reduce((acc, o) => acc + (o.size || 0), 0);
    const dbDocumentsCount = animals.reduce(
      (acc, a) => acc + (Array.isArray(a.documentos) ? a.documentos.length : 0),
      0
    );

    res.json({
      databaseSize: 1048576,
      databaseSizeBytes: 0,
      databaseSizeFormatted: 'Supabase Cloud (PostgreSQL)',
      databaseProvider: 'Supabase Cloud (PostgreSQL)',
      storageProvider: `Cloudflare R2 (${R2_BUCKET_NAME})`,
      totalAnimals: animals.length,
      animalsCount: animals.length,
      totalOwners: owners.length,
      ownersCount: owners.length,
      totalMovements: movements.length,
      movementsCount: movements.length,
      totalCampaigns: campaigns.length,
      campaignsCount: campaigns.length,
      totalStallions: stallions.length,
      stallionsCount: stallions.length,
      totalUsers: users.length,
      usersCount: users.length,
      totalAuditLogs: audit.length,
      auditLogsCount: audit.length,
      documentsCount: realObjects.length || dbDocumentsCount,
      documentsTotalSize: r2TotalBytes,
      documentsSizeBytes: r2TotalBytes,
      documentsSizeFormatted: formatFileSize(r2TotalBytes),
      lastModified: new Date().toISOString(),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/admin/backup/export-url', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { buffer, docsIncluded } = await buildFullBackupZipBuffer();
    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `marisma_backup_${dateStr}.zip`;

    await auditLog(req, 'DESCARGA_COPIA_SEGURIDAD', 'SISTEMA', 'BACKUP_ZIP', {
      docsIncluded,
      sizeBytes: buffer.length,
    });

    // Para copias <= 3 MB, devolver el ZIP en la misma respuesta JSON evitando bloqueos CORS de R2 en fetch()
    if (buffer.length <= 3 * 1024 * 1024) {
      return res.json({
        directBase64: buffer.toString('base64'),
        filename,
        sizeBytes: buffer.length,
        docsIncluded,
      });
    }

    await cleanupExpiredBackupObjects();
    const tempKey = `_backups/${Date.now()}_${filename}`;
    await dataAdapter.uploadDocument(tempKey, buffer, 'application/zip');
    const downloadUrl = await dataAdapter.getPresignedDownloadUrl(tempKey, {
      expiresIn: 900,
      downloadFilename: filename,
      contentType: 'application/zip',
    });

    res.json({
      downloadUrl,
      filename,
      sizeBytes: buffer.length,
      docsIncluded,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/admin/backup/export', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { buffer, docsIncluded } = await buildFullBackupZipBuffer();
    const filename = `marisma_backup_${new Date().toISOString().slice(0, 10)}.zip`;

    await auditLog(req, 'DESCARGA_COPIA_SEGURIDAD', 'SISTEMA', 'BACKUP_ZIP', {
      docsIncluded,
      sizeBytes: buffer.length,
    });

    // Si supera 4 MB (límite de respuesta en Vercel Serverless), servir vía Presigned URL de R2
    if (buffer.length > 4 * 1024 * 1024) {
      const tempKey = `_backups/${Date.now()}_${filename}`;
      await dataAdapter.uploadDocument(tempKey, buffer, 'application/zip');
      const downloadUrl = await dataAdapter.getPresignedDownloadUrl(tempKey, {
        expiresIn: 900,
        downloadFilename: filename,
        contentType: 'application/zip',
      });
      return res.redirect(302, downloadUrl);
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/admin/backup/download', requireAdmin, async (_req: AuthenticatedRequest, res) => {
  res.redirect('/api/admin/backup/export');
});

app.post('/api/admin/backup/restore-zip/presign', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { filename, size } = req.body || {};
    if (!filename || typeof filename !== 'string' || !filename.toLowerCase().endsWith('.zip')) {
      return res.status(400).json({ error: 'Sólo se permiten archivos de copia de seguridad en formato .ZIP' });
    }
    if (typeof size === 'number' && size > MAX_ZIP_SIZE_BYTES) {
      return res.status(400).json({ error: 'El archivo ZIP excede el límite máximo de 250 MB' });
    }

    const cleanName = sanitizeStorageSegment(path.basename(filename)) || 'backup.zip';
    const storageFilename = `_backups/restore_${Date.now()}_${cleanName}`;
    const uploadUrl = await dataAdapter.getPresignedUploadUrl(storageFilename, 'application/zip', 600);

    res.json({
      uploadUrl,
      storageFilename,
      contentType: 'application/zip',
      expiresIn: 600,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/admin/backup/restore-zip/process', requireAdmin, async (req: AuthenticatedRequest, res) => {
  const { storageFilename } = req.body || {};
  if (!storageFilename || typeof storageFilename !== 'string' || !storageFilename.startsWith('_backups/')) {
    return res.status(400).json({ error: 'Clave de respaldo temporal inválida' });
  }

  try {
    await verifyUploadedR2Signature(storageFilename, 'application/zip', MAX_ZIP_SIZE_BYTES);
    const { data: zipBuffer, error } = await dataAdapter.downloadDocument(storageFilename);
    if (error || !zipBuffer) {
      return res.status(404).json({ error: 'No se encontró el archivo ZIP en Cloudflare R2' });
    }

    const { restoredDocs } = await processBackupZipBuffer(zipBuffer, req);

    res.json({
      success: true,
      message: 'Copia de seguridad restaurada correctamente',
      documentosRestaurados: restoredDocs,
    });
  } catch (error: any) {
    console.error('Error restaurando backup ZIP desde R2:', error);
    res.status(500).json({ error: 'Error al restaurar la copia de seguridad: ' + error.message });
  } finally {
    await dataAdapter.deleteDocument(storageFilename).catch(() => {});
  }
});

app.post('/api/admin/backup/restore-zip', requireAdmin, uploadZip.single('file'), async (req: AuthenticatedRequest, res) => {
  try {
    const file = req.file;
    if (!file || !file.buffer) {
      return res.status(400).json({ error: 'No se ha subido ningún archivo ZIP de copia de seguridad' });
    }

    const { restoredDocs } = await processBackupZipBuffer(file.buffer, req);

    res.json({
      success: true,
      message: 'Copia de seguridad restaurada correctamente',
      documentosRestaurados: restoredDocs,
    });
  } catch (error: any) {
    console.error('Error restaurando backup ZIP:', error);
    res.status(500).json({ error: 'Error al restaurar la copia de seguridad: ' + error.message });
  }
});

// ==========================================
// 12. EXPORTACIONES ODS OFICIALES
// ==========================================
app.get('/api/export/equinos-ods', async (req: AuthenticatedRequest, res) => {
  try {
    const campanaRaw = (req.query.campana as string) || '2025-2026';
    const campana = campanaRaw.replace(/[^\w.-]/g, '_');
    const [animals, owners, movements, stallions] = await Promise.all([
      dataAdapter.getAnimals(campana, 'EQUINO'),
      dataAdapter.getOwners(campana),
      dataAdapter.getMovements(campana),
      dataAdapter.getStallions(campana),
    ]);

    const odsBuffer = await OdsExportService.generateEquinosWorkbook({
      campaign: campana,
      animals,
      owners,
      movements,
      stallions,
    });

    const filename = `CENSO_EQUINO_HINOJOS_${campana}.ods`;
    res.setHeader('Content-Type', 'application/vnd.oasis.opendocument.spreadsheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(odsBuffer);
  } catch (error: any) {
    console.error('Error generando ODS Equinos:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/export/bovinos-ods', async (req: AuthenticatedRequest, res) => {
  try {
    const campanaRaw = (req.query.campana as string) || '2025-2026';
    const campana = campanaRaw.replace(/[^\w.-]/g, '_');
    const [animals, owners] = await Promise.all([
      dataAdapter.getAnimals(campana, 'BOVINO'),
      dataAdapter.getOwners(campana),
    ]);

    const odsBuffer = await OdsExportService.generateBovinosWorkbook({
      campaign: campana,
      animals,
      owners,
    });

    const filename = `CENSO_BOVINO_HINOJOS_${campana}.ods`;
    res.setHeader('Content-Type', 'application/vnd.oasis.opendocument.spreadsheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(odsBuffer);
  } catch (error: any) {
    console.error('Error generando ODS Bovinos:', error);
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 13. MÓDULO ENTRADAS (MARISMA DE HINOJOS - DOÑANA)
// ==========================================

// Listar remesas
app.get('/api/entradas', async (req: AuthenticatedRequest, res) => {
  try {
    const campana = (req.query.campana as string) || undefined;
    const remesas = await dataAdapter.getEntradasRemesas(campana);
    res.json(remesas);
  } catch (error: any) {
    console.error('Error en GET /api/entradas:', error);
    res.status(500).json({ error: error.message });
  }
});

// Detalle de remesa
app.get('/api/entradas/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const remesa = await dataAdapter.getEntradaRemesaById(req.params.id);
    if (!remesa) return res.status(404).json({ error: 'Remesa de entrada no encontrada' });
    res.json(remesa);
  } catch (error: any) {
    console.error('Error en GET /api/entradas/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

// Guardar/Crear remesa
app.post('/api/entradas', async (req: AuthenticatedRequest, res) => {
  try {
    const remesaData: EntradaRemesa = req.body;
    
    // Validación de seguridad municipal: No permitir entradas sin titulares
    const validPersonas = (remesaData.personas || []).filter(
      (p: any) => p && typeof p.nombreApellidos === 'string' && p.nombreApellidos.trim().length > 0
    );
    if (validPersonas.length === 0) {
      return res.status(400).json({
        error: 'No es posible registrar una solicitud de entrada sin ningún titular o persona autorizada.',
      });
    }

    if (!remesaData.id) {
      remesaData.id = `REM-${Date.now()}`;
    }

    // Bloquear creación de nueva remesa si alguna de sus fechas ya pertenece a otra remesa ENVIADA o ENVIANDO
    const requestedDates = new Set(
      (remesaData.fechas || []).map((f) => String(f || '').trim()).filter(Boolean)
    );
    if (requestedDates.size > 0) {
      const existingInCampaign = await dataAdapter.getEntradasRemesas(remesaData.campana);
      const sentConflict = existingInCampaign.find(
        (r) =>
          r.id !== remesaData.id &&
          (r.estado === 'ENVIADO' || r.estado === 'ENVIANDO') &&
          (r.fechas || []).some((f) => requestedDates.has(String(f || '').trim()))
      );
      if (sentConflict) {
        return res.status(409).json({
          error: `Ya existe una solicitud enviada para esas fechas ("${sentConflict.tituloOficial}"). Edite esa remesa existente en lugar de crear una duplicada.`,
        });
      }
    }

    if (req.user) {
      remesaData.creadoPorUsuarioId = req.user.id;
      const dbUser = await dataAdapter.getUserById(req.user.id);
      remesaData.creadoPorNombre = dbUser ? dbUser.nombreCompleto : req.user.username;
    }

    const saved = await dataAdapter.saveEntradaRemesa(remesaData);

    await auditLog(req, remesaData.estado === 'ENVIADO' ? 'ENVIO_PERMISOS_DONANA' : 'CREAR_ENTRADA', 'ENTRADA', saved.id, {
      titulo: saved.tituloOficial,
      tipo: saved.tipoRemesa,
      fechas: saved.fechas,
      totalPersonas: saved.personas?.length || 0,
    });

    res.status(201).json(saved);
  } catch (error: any) {
    console.error('Error en POST /api/entradas:', error);
    res.status(500).json({ error: error.message });
  }
});

// Eliminar remesa
app.delete('/api/entradas/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const { id } = req.params;
    await dataAdapter.deleteEntradaRemesa(id);

    await auditLog(req, 'ELIMINAR_ENTRADA', 'ENTRADA', id, {});
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error en DELETE /api/entradas/:id:', error);
    res.status(500).json({ error: error.message });
  }
});

async function buildEntradaXlsxForRemesa(remesa: EntradaRemesa): Promise<Buffer> {
  const owners = await dataAdapter.getOwners(remesa.campana);
  const ownerDniById: Record<string, string> = {};
  for (const ow of owners) {
    if (ow.id && ow.dniCif) {
      ownerDniById[ow.id] = ow.dniCif;
    }
  }
  return await generateEntradaXlsx(remesa, ownerDniById);
}

// Descargar XLSX oficial de la remesa (mantiene alias /download-ods por compatibilidad)
const handleDownloadEntradaXlsx = async (req: AuthenticatedRequest, res: express.Response) => {
  try {
    const remesa = await dataAdapter.getEntradaRemesaById(req.params.id);
    if (!remesa) return res.status(404).json({ error: 'Remesa no encontrada' });

    const buffer = await buildEntradaXlsxForRemesa(remesa);
    const filename = buildEntradaXlsxFilename(remesa.campana);

    await auditLog(req, 'DESCARGA_ODS_ENTRADA', 'ENTRADA', remesa.id, {
      archivo: filename,
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
    );
    res.send(buffer);
  } catch (error: any) {
    console.error('Error descargando XLSX de entrada:', error);
    res.status(500).json({ error: error.message });
  }
};

app.get('/api/entradas/:id/download-xlsx', handleDownloadEntradaXlsx);
app.get('/api/entradas/:id/download-ods', handleDownloadEntradaXlsx);

// Enviar remesa por correo electrónico
app.post('/api/entradas/:id/enviar-email', async (req: AuthenticatedRequest, res) => {
  try {
    const remesa = await dataAdapter.getEntradaRemesaById(req.params.id);
    if (!remesa) return res.status(404).json({ error: 'Remesa no encontrada' });

    // Prevención de doble envío / concurrencia
    if (remesa.estado === 'ENVIANDO') {
      const lastUpdate = remesa.actualizadoEn ? new Date(remesa.actualizadoEn).getTime() : 0;
      const now = Date.now();
      // Si lleva menos de 2 minutos procesándose, evitar envío concurrente / duplicado
      if (now - lastUpdate < 120000) {
        return res.status(409).json({
          error: 'La remesa ya se está enviando a Doñana en este momento. Por favor, espere unos segundos a que finalice el proceso.',
        });
      }
    }

    const previousEstado = (remesa.estado === 'ENVIANDO' ? 'BORRADOR' : remesa.estado) || 'BORRADOR';

    // BLOQUEO PREVENTIVO: Marcar en base de datos como ENVIANDO de inmediato
    await dataAdapter.updateEntradaRemesaEstado(remesa.id, { estado: 'ENVIANDO' });
    remesa.estado = 'ENVIANDO';

    try {
      const { destinatariosOverride } = req.body;
      const xlsxBuffer = await buildEntradaXlsxForRemesa(remesa);

      let currentUser: User | null = null;
      if (req.user) {
        currentUser = await dataAdapter.getUserById(req.user.id);
      }
      if (!currentUser) {
        currentUser = {
          id: req.user?.id || 'admin',
          username: req.user?.username || 'admin',
          nombreCompleto: 'Usuario Administrador',
          rol: 'ADMINISTRADOR',
          cargo: 'Responsable',
          email: '',
          avatarInitials: 'AD',
          activo: true,
        };
      }

      const sendResult = await sendEntradaEmail({
        remesa,
        odsBuffer: xlsxBuffer,
        destinatariosOverride,
        user: currentUser,
      });

      // Actualizar estado de la remesa a ENVIADO de forma definitiva
      const fechaEnvioEmail = new Date().toISOString();
      const destinatariosEmail = sendResult.recipients.join(', ');
      const archivoOdsNombre = buildEntradaXlsxFilename(remesa.campana);

      await dataAdapter.updateEntradaRemesaEstado(remesa.id, {
        estado: 'ENVIADO',
        fechaEnvioEmail,
        destinatariosEmail,
        archivoOdsNombre,
      });

      remesa.estado = 'ENVIADO';
      remesa.fechaEnvioEmail = fechaEnvioEmail;
      remesa.destinatariosEmail = destinatariosEmail;
      remesa.archivoOdsNombre = archivoOdsNombre;

      await auditLog(req, 'ENVIO_PERMISOS_DONANA', 'ENTRADA', remesa.id, {
        titulo: remesa.tituloOficial,
        destinatarios: sendResult.recipients,
        bcc: sendResult.bcc,
        messageId: sendResult.messageId,
      });

      res.json({ success: true, remesa, sendResult });
    } catch (sendError: any) {
      console.error('Error durante el envío de la remesa, revirtiendo estado en BD:', sendError);
      await dataAdapter.updateEntradaRemesaEstado(remesa.id, { estado: previousEstado }).catch((revErr) => {
        console.error('Error al revertir estado de remesa:', revErr);
      });
      throw sendError;
    }
  } catch (error: any) {
    console.error('Error enviando remesa por email:', error);
    res.status(500).json({ error: error.message });
  }
});

async function registerUploadedGuia(
  req: AuthenticatedRequest,
  params: {
    storageFilename: string;
    originalName: string;
    fileSize: number;
    animalId?: string;
    plazaNumero?: string;
    chip?: string;
  }
) {
  const { storageFilename, originalName, fileSize, animalId, plazaNumero, chip } = params;
  const sizeStr = formatFileSize(fileSize);
  const docUrl = `/uploads/documents/${storageFilename}`;
  const docId = `guia-${Date.now()}`;

  // Si el animal existe en el censo, agregar la guía a su expediente en Documentación Adjunta
  // SIN modificar fecha_ultima_revision ni estado_presencia
  const animalsToUpdate: Animal[] = [];
  if (animalId) {
    const a = await dataAdapter.getAnimalById(animalId);
    if (a) animalsToUpdate.push(a);
  }
  if (chip || plazaNumero) {
    const allAnimals = await dataAdapter.getAnimals();
    const matches = allAnimals.filter(
      (a) =>
        (chip && a.identificacion1 && a.identificacion1.trim() === String(chip).trim()) ||
        (plazaNumero && a.plazaNumero && a.plazaNumero.trim().toUpperCase() === String(plazaNumero).trim().toUpperCase())
    );
    for (const m of matches) {
      if (!animalsToUpdate.some((x) => x.id === m.id)) {
        animalsToUpdate.push(m);
      }
    }
  }

  for (const animal of animalsToUpdate) {
    const newDoc: AnimalDocument = {
      id: docId,
      nombre: `Guía Traslado ${animal.plazaNumero ? `(${animal.plazaNumero})` : ''} - ${originalName}`,
      tipo: 'GUIA_SANITARIA',
      fechaSubida: getTodayDDMMYYYY(),
      tamano: sizeStr,
      url: docUrl,
    };
    animal.documentos = [...(animal.documentos || []), newDoc];
    await dataAdapter.saveAnimal(animal);

    await auditLog(req, 'ALTA', 'DOCUMENTO', newDoc.id, {
      animalId: animal.id,
      plaza: animal.plazaNumero,
      documento: newDoc.nombre,
      origen: 'MODULO_ENTRADAS',
    });
  }

  return {
    success: true,
    documentId: docId,
    documentName: originalName,
    documentUrl: docUrl,
    size: sizeStr,
  };
}

// Presign & Confirm para Guía de Traslado (subida directa navegador -> R2 sin límite de 4.5 MB)
app.post('/api/entradas/upload-guia/presign', async (req: AuthenticatedRequest, res) => {
  try {
    const { filename, contentType, size, animalId } = req.body || {};
    if (!filename || typeof filename !== 'string') {
      return res.status(400).json({ error: 'El nombre de archivo es obligatorio' });
    }
    if (!ALLOWED_DOC_MIME_TYPES.has(contentType)) {
      return res.status(400).json({ error: 'El archivo debe ser un PDF, JPG o PNG válido' });
    }
    if (typeof size === 'number' && size > MAX_DOC_SIZE_BYTES) {
      return res.status(400).json({ error: 'El archivo excede el límite máximo permitido de 25 MB' });
    }

    const cleanName = sanitizeStorageSegment(path.basename(filename)) || 'guia';
    const cleanAnimal = sanitizeStorageSegment(animalId || 'externo') || 'externo';
    const storageFilename = `guia_${cleanAnimal}_${Date.now()}_${cleanName}`;
    const uploadUrl = await dataAdapter.getPresignedUploadUrl(storageFilename, contentType, 300);

    res.json({
      uploadUrl,
      storageFilename,
      contentType,
      expiresIn: 300,
    });
  } catch (error: any) {
    console.error('Error generando URL prefirmada de guía:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/entradas/upload-guia/confirm', async (req: AuthenticatedRequest, res) => {
  try {
    const { storageFilename, originalName, contentType, size, animalId, plazaNumero, chip } = req.body || {};
    if (!storageFilename || typeof storageFilename !== 'string') {
      return res.status(400).json({ error: 'Falta storageFilename' });
    }
    const safeFilename = path.basename(storageFilename);
    if (!safeFilename.startsWith('guia_')) {
      return res.status(400).json({ error: 'Clave de guía no válida' });
    }
    if (!ALLOWED_DOC_MIME_TYPES.has(contentType)) {
      return res.status(400).json({ error: 'El archivo debe ser un PDF, JPG o PNG válido' });
    }

    const actualSize = await verifyUploadedR2Signature(safeFilename, contentType, MAX_DOC_SIZE_BYTES);
    const result = await registerUploadedGuia(req, {
      storageFilename: safeFilename,
      originalName: originalName || safeFilename,
      fileSize: actualSize,
      animalId,
      plazaNumero,
      chip,
    });

    res.status(201).json(result);
  } catch (error: any) {
    console.error('Error confirmando guía de traslado:', error);
    res.status(error.message?.includes('formato') ? 400 : 500).json({ error: error.message });
  }
});

// Limpiar guía de traslado cuando se retira un equino/guía sin guardar en la remesa
app.post('/api/entradas/cleanup-guia', async (req: AuthenticatedRequest, res) => {
  try {
    const { guiaArchivoUrl, guiaDocumentoId, animalId } = req.body || {};
    if (!guiaArchivoUrl || typeof guiaArchivoUrl !== 'string') {
      return res.status(400).json({ error: 'Falta guiaArchivoUrl' });
    }
    const filename = path.basename(guiaArchivoUrl.split('?')[0]);
    if (!filename.startsWith('guia_')) {
      return res.status(400).json({ error: 'Ruta de guía no válida' });
    }

    const deleted = await dataAdapter.cleanupGuiaArchivo({
      guiaArchivoUrl,
      guiaDocumentoId,
      animalId,
    });

    if (deleted) {
      await auditLog(req, 'BAJA', 'DOCUMENTO', guiaDocumentoId || filename, {
        animalId,
        archivo: filename,
        origen: 'MODULO_ENTRADAS_RETIRADA',
      });
    }

    res.json({ success: true, deleted });
  } catch (error: any) {
    console.error('Error limpiando guía de traslado:', error);
    res.status(500).json({ error: error.message });
  }
});

// Subir Guía de Traslado para un animal en una entrada (fallback legacy < 4.5 MB)
app.post('/api/entradas/upload-guia', uploadMemory.single('file'), async (req: AuthenticatedRequest, res) => {
  try {
    const file = req.file;
    const { animalId, plazaNumero, chip } = req.body;

    if (!file) return res.status(400).json({ error: 'No se ha subido ningún archivo' });
    if (!hasValidSignature(file.buffer, file.mimetype)) {
      return res.status(400).json({ error: 'El archivo debe ser un PDF, JPG o PNG válido' });
    }

    const cleanName = sanitizeStorageSegment(file.originalname);
    const storageFilename = `guia_${sanitizeStorageSegment(animalId || 'externo')}_${Date.now()}_${cleanName}`;

    await dataAdapter.uploadDocument(storageFilename, file.buffer, file.mimetype);

    const result = await registerUploadedGuia(req, {
      storageFilename,
      originalName: file.originalname,
      fileSize: file.size,
      animalId,
      plazaNumero,
      chip,
    });

    res.status(201).json(result);
  } catch (error: any) {
    console.error('Error subiendo guía de traslado:', error);
    res.status(500).json({ error: error.message });
  }
});

// Obtener historial de autorizaciones de entrada de un animal concreto
app.get('/api/entradas/animal/:animalId', async (req: AuthenticatedRequest, res) => {
  try {
    const list = await dataAdapter.getEntradasByAnimalId(req.params.animalId);
    res.json(list);
  } catch (error: any) {
    console.error('Error en GET /api/entradas/animal/:animalId:', error);
    res.status(500).json({ error: error.message });
  }
});

// Configuración SMTP
app.get('/api/settings/smtp', requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const config = await getSmtpConfig();
    res.json({
      ...config,
      pass: config.pass ? '••••••••' : '',
      hasPass: Boolean(config.pass),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/settings/smtp', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { host, port, secure, user, pass, fromName, destinatarios, bcc } = req.body;

    if (host !== undefined && String(host).trim() && !isSafeSmtpHost(String(host).trim())) {
      return res.status(400).json({ error: 'El servidor SMTP especificado no es una dirección externa válida o está restringida.' });
    }
    if (port !== undefined && String(port).trim() !== '') {
      const parsedPort = Number(port);
      if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
        return res.status(400).json({ error: 'El puerto SMTP debe ser un número entero válido entre 1 y 65535.' });
      }
    }

    if (host !== undefined) await dataAdapter.setSetting('entradas_smtp_host', host.trim());
    if (port !== undefined) await dataAdapter.setSetting('entradas_smtp_port', String(port).trim());
    if (secure !== undefined) await dataAdapter.setSetting('entradas_smtp_secure', String(Boolean(secure)));
    if (user !== undefined) await dataAdapter.setSetting('entradas_smtp_user', user.trim());
    if (pass && pass !== '••••••••' && pass !== '********') {
      const encrypted = encryptPassword(pass.trim());
      await dataAdapter.setSetting('entradas_smtp_pass', encrypted);
    }
    if (fromName !== undefined) await dataAdapter.setSetting('entradas_smtp_from_name', fromName.trim());
    if (destinatarios !== undefined) await dataAdapter.setSetting('entradas_email_destinatarios', destinatarios.trim());
    if (bcc !== undefined) await dataAdapter.setSetting('entradas_email_bcc', bcc.trim());

    await auditLog(req, 'MODIFICACION', 'SISTEMA', 'config-smtp', {
      host,
      user,
      destinatarios,
      bcc,
    });

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/settings/smtp-test', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    let { host, port, secure, user, pass, fromName, testRecipient } = req.body;
    const storedSmtp = await getSmtpConfig();

    const effectiveHost = String(host || storedSmtp.host || '').trim();
    const effectivePort = port !== undefined && String(port).trim() !== '' ? Number(port) : Number(storedSmtp.port || 587);
    const effectiveUser = String(user || storedSmtp.user || '').trim();
    const hasExplicitNewPass = Boolean(pass && pass !== '••••••••' && pass !== '********');
    const destinationChanged =
      effectiveHost.toLowerCase() !== (storedSmtp.host || '').trim().toLowerCase() ||
      effectivePort !== Number(storedSmtp.port || 587) ||
      effectiveUser.toLowerCase() !== (storedSmtp.user || '').trim().toLowerCase();

    if (!hasExplicitNewPass) {
      if (destinationChanged && storedSmtp.pass) {
        return res.status(400).json({
          error: 'Por seguridad, debe introducir nuevamente la contraseña SMTP al cambiar el servidor, puerto o usuario.',
        });
      }
      pass = storedSmtp.pass || '';
    }

    const config: SmtpConfig = {
      host: effectiveHost,
      port: effectivePort,
      secure: secure !== undefined ? Boolean(secure) : storedSmtp.secure,
      user: effectiveUser,
      pass,
      fromName: fromName || storedSmtp.fromName || 'Ayuntamiento de Hinojos',
      destinatarios: '',
      bcc: '',
    };

    await auditLog(req, 'PRUEBA_SMTP', 'SISTEMA', 'config-smtp', {
      host: config.host,
      port: config.port,
      testRecipient: testRecipient || null,
    });

    const result = await testSmtpConnection(config, testRecipient);
    res.json(result);
  } catch (error: any) {
    console.error('Error probando SMTP:', error);
    res.status(400).json({ error: error.message });
  }
});

// ==============================================================================
// MÓDULO PIGGAN (AISLADO - EXTRACCIÓN IA Y COMPARATIVA DE CENSO OFICIAL)
// ==============================================================================

app.get('/api/piggan/ai-config', requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const config = await getPigganAiConfig();
    res.json({
      provider: config.provider,
      model: config.model,
      baseUrl: config.baseUrl || '',
      apiKey: config.apiKey ? '••••••••' : '',
      hasApiKey: Boolean(config.apiKey),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/piggan/ai-config', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { provider, model, baseUrl, apiKey } = req.body || {};
    await savePigganAiConfig({ provider, model, baseUrl, apiKey });

    await auditLog(req, 'CONFIGURAR_IA_PIGGAN', 'PIGGAN', 'config-ia-piggan', {
      provider,
      model,
      baseUrl: baseUrl ? '[personalizada]' : '[predeterminada]',
      apiKeyActualizada: Boolean(apiKey && apiKey !== '••••••••' && apiKey !== '********'),
    });

    res.json({ success: true });
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

app.post('/api/piggan/ai-test', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { provider, model, baseUrl, apiKey } = req.body || {};
    await auditLog(req, 'PRUEBA_IA_PIGGAN', 'PIGGAN', 'config-ia-piggan', {
      provider: provider || null,
      model: model || null,
      customBaseUrl: Boolean(baseUrl),
    });
    const result = await testPigganAiConnection({ provider, model, baseUrl, apiKey });
    res.json(result);
  } catch (error: any) {
    console.error('Error probando API IA PIGGAN:', error);
    res.status(400).json({ error: error.message });
  }
});

app.post('/api/piggan/extract-batch', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { especie, pages, batchIndex, totalBatches } = req.body || {};
    if (especie !== 'EQUINO' && especie !== 'BOVINO') {
      return res.status(400).json({ error: 'Especie no válida. Debe ser EQUINO o BOVINO.' });
    }
    if (!Array.isArray(pages) || pages.length === 0) {
      return res.status(400).json({ error: 'Debe enviar al menos una página en el lote.' });
    }

    const result = await extractPigganBatchWithAi({
      especie: especie as AnimalType,
      pages,
      batchIndex: Number(batchIndex) || 0,
      totalBatches: Number(totalBatches) || 1,
    });

    res.json(result);
  } catch (error: any) {
    console.error('Error extrayendo lote PIGGAN con IA:', error);
    const isTimeout = error?.name === 'TimeoutError' || /timeout/i.test(error?.message || '');
    res.status(isTimeout ? 504 : 400).json({ error: error.message || 'Error al analizar el lote con la IA.' });
  }
});

app.post('/api/piggan/chat', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { contextText, messages } = req.body || {};
    if (!contextText || typeof contextText !== 'string') {
      return res.status(400).json({ error: 'Falta el contexto de datos PIGGAN para realizar la consulta.' });
    }
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Debe enviar al menos una pregunta.' });
    }

    const result = await chatWithPigganAi({ contextText, messages });
    res.json(result);
  } catch (error: any) {
    console.error('Error en chat IA PIGGAN:', error);
    const isTimeout = error?.name === 'TimeoutError' || /timeout/i.test(error?.message || '');
    res.status(isTimeout ? 504 : 400).json({ error: error.message || 'Error al consultar al asistente IA.' });
  }
});

app.get('/api/piggan/data', requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const [equino, bovino] = await Promise.all([
      dataAdapter.getPigganSnapshot('EQUINO'),
      dataAdapter.getPigganSnapshot('BOVINO'),
    ]);
    res.json({ equino, bovino });
  } catch (error: any) {
    console.error('Error cargando datos PIGGAN:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/piggan/records', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const especie = String(req.query.especie || '').toUpperCase();
    if (especie !== 'EQUINO' && especie !== 'BOVINO') {
      return res.status(400).json({ error: 'Parámetro especie inválido. Use EQUINO o BOVINO.' });
    }
    const result = await dataAdapter.getPigganLookupRecords(especie as AnimalType);
    res.json(result);
  } catch (error: any) {
    console.error('Error consultando registros PIGGAN para autorrelleno:', error);
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/piggan/save', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { meta, animals } = req.body || {};
    if (!meta || (meta.especie !== 'EQUINO' && meta.especie !== 'BOVINO')) {
      return res.status(400).json({ error: 'Metadatos o especie de PIGGAN no válidos.' });
    }
    if (!Array.isArray(animals)) {
      return res.status(400).json({ error: 'La lista de animales extraídos debe ser un array.' });
    }

    const cleanMeta: PigganImportMeta = {
      especie: meta.especie,
      archivoNombre: String(meta.archivoNombre || 'documento_piggan.pdf'),
      fechaImportacion: meta.fechaImportacion || new Date().toISOString(),
      fechaDocumento: meta.fechaDocumento || undefined,
      explotacionCodigo: meta.explotacionCodigo || undefined,
      totalRegistros: animals.length,
      totalPaginas: Number(meta.totalPaginas) || 0,
      proveedorIa: meta.proveedorIa || undefined,
      modeloIa: meta.modeloIa || undefined,
      usuarioNombre: req.user?.username || 'Administrador',
      resumen: meta.resumen || undefined,
      actualizadoEn: new Date().toISOString(),
    };

    const cleanAnimals = animals as PigganAnimalRecord[];
    await dataAdapter.replacePigganSnapshot(cleanMeta, cleanAnimals);

    await auditLog(req, 'IMPORTAR_PIGGAN', 'PIGGAN', cleanMeta.especie, {
      especie: cleanMeta.especie,
      archivoNombre: cleanMeta.archivoNombre,
      totalRegistros: cleanAnimals.length,
      totalPaginas: cleanMeta.totalPaginas,
      proveedorIa: cleanMeta.proveedorIa,
      modeloIa: cleanMeta.modeloIa,
    });

    const saved = await dataAdapter.getPigganSnapshot(cleanMeta.especie);
    res.json({ success: true, snapshot: saved });
  } catch (error: any) {
    console.error('Error guardando snapshot PIGGAN:', error);
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/piggan/:especie', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const especie = String(req.params.especie || '').toUpperCase();
    if (especie !== 'EQUINO' && especie !== 'BOVINO') {
      return res.status(400).json({ error: 'Especie no válida.' });
    }
    await dataAdapter.clearPigganSnapshot(especie as AnimalType);
    await auditLog(req, 'BAJA', 'PIGGAN', especie, {
      especie,
      motivo: 'Limpieza manual de datos PIGGAN',
    });
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Middleware global para manejo seguro de errores de Express y Multer
app.use((err: any, _req: any, res: any, next: any) => {
  if (err) {
    console.error('[EXPRESS ERROR]:', err.message || err);
    return res.status(err.status || 400).json({ error: err.message || 'Error procesando la solicitud' });
  }
  next();
});

export { app };
export default function handler(req: any, res: any) {
  return app(req, res);
}

