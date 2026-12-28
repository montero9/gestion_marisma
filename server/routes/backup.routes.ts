import path from 'node:path';
import JSZip from 'jszip';
import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import { R2_BUCKET_NAME } from '../r2Client.js';
import { requireAdmin, type AuthenticatedRequest } from '../auth.js';
import {
  auditLog,
  sendSafeError,
  extensionMatchesMime,
  ALLOWED_DOC_MIME_TYPES,
  MAX_DOC_SIZE_BYTES,
  MAX_ZIP_SIZE_BYTES,
  inferMimeTypeFromFilename,
  formatFileSize,
  sanitizeStorageSegment,
  uploadZip,
  hasValidSignature,
  verifyUploadedR2Signature,
  runWithConcurrency,
} from '../utils/routeHelpers.js';

export function registerBackupRoutes(app: Express) {
const TEMP_BACKUP_MAX_AGE_MS = 60 * 60 * 1000; // 1 hora

async function cleanupExpiredBackupObjects(maxAgeMs = TEMP_BACKUP_MAX_AGE_MS) {
  try {
    const tempBackups = await dataAdapter.listDocuments('_backups/');
    const cutoff = Date.now() - maxAgeMs;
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

/**
 * Lee una entrada ZIP en streaming imponiendo límites estrictos por archivo y acumulados
 * para abortar ZIP bombs antes de agotar la memoria RAM.
 */
async function readZipEntryWithLimit(
  entry: JSZip.JSZipObject,
  maxEntryBytes: number,
  maxTotalBytes: number,
  tracker: { totalBytes: number }
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let entryBytes = 0;
    const stream = entry.nodeStream('nodebuffer');
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      try {
        (stream as any).destroy?.();
      } catch {}
      reject(err);
    };

    stream.on('data', (chunk: Buffer) => {
      if (settled) return;
      entryBytes += chunk.length;
      if (entryBytes > maxEntryBytes) {
        fail(new Error(`El archivo "${entry.name}" dentro del backup ZIP excede el tamaño máximo permitido.`));
        return;
      }
      tracker.totalBytes += chunk.length;
      if (tracker.totalBytes > maxTotalBytes) {
        fail(new Error('El contenido descomprimido del backup ZIP excede el límite máximo permitido.'));
        return;
      }
      chunks.push(chunk);
    });

    stream.on('error', (err: Error) => fail(err));
    stream.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
  });
}


async function buildFullBackupZipBuffer(): Promise<{ buffer: Buffer; docsIncluded: number }> {
  const [fullData, r2Objects] = await Promise.all([
    dataAdapter.getFullBackupData(),
    dataAdapter.listDocuments().catch(() => []),
  ]);

  const exportDate = new Date().toISOString();
  const backupData = {
    exportDate,
    version: '2.0',
    database: 'Supabase Postgres + Cloudflare R2 Backup',
    data: fullData,
  };

  const zip = new JSZip();
  zip.file('database_export.json', JSON.stringify(backupData, null, 2));

  const docObjects = r2Objects.filter((obj) => obj.key && !obj.key.startsWith('_backups/'));
  let docsIncluded = 0;
  await runWithConcurrency(docObjects, 6, async (obj) => {
    const { data } = await dataAdapter.downloadDocument(obj.key);
    if (data) {
      zip.file(`documents/${path.basename(obj.key)}`, data);
      docsIncluded++;
    }
  });

  const manifest = {
    entidad: 'Ayuntamiento de Hinojos - Control Ganadero Marisma',
    exportDate,
    version: '2.0',
    databaseProvider: 'Supabase Cloud (PostgreSQL)',
    storageProvider: `Cloudflare R2 (${R2_BUCKET_NAME})`,
    documentsIncluded: docsIncluded,
    counts: {
      campaigns: fullData.campaigns.length,
      associations: fullData.associations.length,
      owners: fullData.owners.length,
      stallions: fullData.stallions.length,
      animals: fullData.animals.length,
      movements: fullData.movements.length,
      entradas_remesas: fullData.entradas_remesas.length,
      entradas_personas: fullData.entradas_personas.length,
      entradas_animales: fullData.entradas_animales.length,
      piggan_imports: fullData.piggan_imports.length,
      piggan_animals: fullData.piggan_animals.length,
      users: fullData.users.length,
      audit: fullData.audit.length,
      settings: Object.keys(fullData.settings).length,
    },
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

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

  const tracker = { totalBytes: 0 };
  const jsonBuffer = await readZipEntryWithLimit(
    exportFile,
    MAX_JSON_UNCOMPRESSED_BYTES,
    MAX_TOTAL_UNCOMPRESSED_BYTES,
    tracker
  );
  const parsed = JSON.parse(jsonBuffer.toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
    throw new Error('El archivo database_export.json no tiene una estructura de backup válida.');
  }

  // Leer y validar en streaming TODOS los documentos ANTES de mutar la base de datos
  const docsToUpload: Array<{ docName: string; docBuffer: Buffer; mimeType: string }> = [];
  for (const [relativePath, zipEntry] of allEntries) {
    if (relativePath.startsWith('documents/') && !zipEntry.dir) {
      const docName = path.basename(relativePath);
      if (!docName || !/^[a-zA-Z0-9._-]+$/.test(docName)) continue;

      const docBuffer = await readZipEntryWithLimit(
        zipEntry,
        MAX_DOC_SIZE_BYTES,
        MAX_TOTAL_UNCOMPRESSED_BYTES,
        tracker
      );
      const mimeType = inferMimeTypeFromFilename(docName);
      if (!ALLOWED_DOC_MIME_TYPES.has(mimeType) || !hasValidSignature(docBuffer, mimeType)) {
        console.warn(`[SEGURIDAD] Archivo ${docName} en backup ZIP omitido por firma binaria no válida.`);
        continue;
      }
      docsToUpload.push({ docName, docBuffer, mimeType });
    }
  }

  const { restoredCounts } = await dataAdapter.restoreFromBackupData(parsed.data);

  let restoredDocs = 0;
  await runWithConcurrency(docsToUpload, 6, async ({ docName, docBuffer, mimeType }) => {
    await dataAdapter.uploadDocument(docName, docBuffer, mimeType);
    restoredDocs++;
  });

  await auditLog(req, 'RESTAURACION_BACKUP', 'SISTEMA', 'RESTORE_ZIP', {
    fechaCopia: parsed.exportDate,
    restaurados: restoredCounts,
    documentosRestaurados: restoredDocs,
  });

  return { restoredCounts, restoredDocs };
}

app.get('/api/admin/backup/stats', requireAdmin, async (_req, res) => {
  try {
    const [counts, r2Objects] = await Promise.all([
      dataAdapter.getBackupStatsCounts(),
      dataAdapter.listDocuments().catch(() => []),
    ]);

    const realObjects = r2Objects.filter((o) => !o.key.startsWith('_backups/'));
    const r2TotalBytes = realObjects.reduce((acc, o) => acc + (o.size || 0), 0);

    res.json({
      databaseSize: 0,
      databaseSizeBytes: 0,
      databaseSizeFormatted: 'Supabase Cloud (PostgreSQL)',
      databaseProvider: 'Supabase Cloud (PostgreSQL)',
      storageProvider: `Cloudflare R2 (${R2_BUCKET_NAME})`,
      totalAnimals: counts.animals,
      animalsCount: counts.animals,
      totalOwners: counts.owners,
      ownersCount: counts.owners,
      totalMovements: counts.movements,
      movementsCount: counts.movements,
      totalCampaigns: counts.campaigns,
      campaignsCount: counts.campaigns,
      totalStallions: counts.stallions,
      stallionsCount: counts.stallions,
      totalUsers: counts.users,
      usersCount: counts.users,
      totalAuditLogs: counts.auditLogs,
      auditLogsCount: counts.auditLogs,
      associationsCount: counts.associations,
      entradasRemesasCount: counts.entradasRemesas,
      pigganAnimalsCount: counts.pigganAnimals,
      documentsCount: realObjects.length,
      documentsTotalSize: r2TotalBytes,
      documentsSizeBytes: r2TotalBytes,
      documentsSizeFormatted: formatFileSize(r2TotalBytes),
      lastModified: new Date().toISOString(),
    });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error obteniendo las estadísticas de respaldo');
  }
});

app.post('/api/admin/backup/export-url', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    await cleanupExpiredBackupObjects();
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

    const tempKey = `_backups/${Date.now()}_${filename}`;
    await dataAdapter.uploadDocument(tempKey, buffer, 'application/zip');
    const downloadUrl = await dataAdapter.getPresignedDownloadUrl(tempKey, {
      expiresIn: 120,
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
    return sendSafeError(res, error, 'Error generando la copia de seguridad');
  }
});

app.get('/api/admin/backup/export', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    await cleanupExpiredBackupObjects();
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
        expiresIn: 120,
        downloadFilename: filename,
        contentType: 'application/zip',
      });
      return res.redirect(302, downloadUrl);
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error exportando la copia de seguridad');
  }
});

app.get('/api/admin/backup/download', requireAdmin, async (_req: AuthenticatedRequest, res) => {
  res.redirect('/api/admin/backup/export');
});

app.post('/api/admin/backup/restore-zip/presign', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { filename, size } = req.body || {};
    if (!filename || typeof filename !== 'string' || !extensionMatchesMime(filename, 'application/zip')) {
      return res.status(400).json({ error: 'Sólo se permiten archivos de copia de seguridad en formato .ZIP' });
    }
    if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) {
      return res.status(400).json({ error: 'Debe indicar el tamaño exacto del archivo ZIP en bytes' });
    }
    if (size > MAX_ZIP_SIZE_BYTES) {
      return res.status(400).json({ error: 'El archivo ZIP excede el límite máximo de 250 MB' });
    }

    await cleanupExpiredBackupObjects();
    const cleanName = sanitizeStorageSegment(path.basename(filename)) || 'backup.zip';
    const storageFilename = `_backups/restore_${Date.now()}_${cleanName}`;
    const uploadUrl = await dataAdapter.getPresignedUploadUrl(storageFilename, 'application/zip', 600, size);

    res.json({
      uploadUrl,
      storageFilename,
      contentType: 'application/zip',
      expiresIn: 600,
    });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error preparando la subida del backup ZIP');
  }
});

app.post('/api/admin/backup/restore-zip/process', requireAdmin, async (req: AuthenticatedRequest, res) => {
  const { storageFilename } = req.body || {};
  const isValidRestoreKey =
    typeof storageFilename === 'string' &&
    storageFilename.startsWith('_backups/restore_') &&
    !storageFilename.includes('..') &&
    storageFilename.split('/').length === 2;
  if (!isValidRestoreKey) {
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
    return sendSafeError(res, error, 'Error al restaurar la copia de seguridad');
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
    return sendSafeError(res, error, 'Error al restaurar la copia de seguridad');
  }
});

}
