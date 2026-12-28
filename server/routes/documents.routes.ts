import fs from 'node:fs';
import path from 'node:path';
import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { Animal, AnimalDocument, Annotation, Stallion } from '../../src/types/marisma.js';
import { requireAdmin, type AuthenticatedRequest } from '../auth.js';
import { requireActiveAuth } from '../middleware/security.js';
import {
  auditLog,
  sendSafeError,
  extensionMatchesMime,
  ALLOWED_DOC_MIME_TYPES,
  MAX_DOC_SIZE_BYTES,
  inferMimeTypeFromFilename,
  formatFileSize,
  getTodayDDMMYYYY,
  sanitizeStorageSegment,
  uploadMemory,
  hasValidSignature,
  verifyUploadedR2Signature,
  isEntradaLinkedDocument,
} from '../utils/routeHelpers.js';

export function registerDocumentsRoutes(app: Express) {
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
      if (!extensionMatchesMime(filename, contentType)) {
        return res.status(400).json({ error: 'La extensión del archivo no coincide con el tipo MIME indicado' });
      }
      if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) {
        return res.status(400).json({ error: 'Debe indicar el tamaño exacto del archivo en bytes' });
      }
      if (size > MAX_DOC_SIZE_BYTES) {
        return res.status(400).json({ error: 'El archivo excede el límite máximo permitido de 25 MB' });
      }

      const cleanName = sanitizeStorageSegment(path.basename(filename)) || 'documento';
      const storageFilename = `${entityId}_${Date.now()}_${cleanName}`;
      const uploadUrl = await dataAdapter.getPresignedUploadUrl(storageFilename, contentType, 300, size);

      res.json({
        uploadUrl,
        storageFilename,
        contentType,
        expiresIn: 300,
      });
    } catch (error: any) {
      return sendSafeError(res, error, 'Error generando la URL de subida');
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
      return sendSafeError(
        res,
        error,
        'Error confirmando el documento subido',
        error?.message?.includes('formato') ? 400 : 500
      );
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
      return sendSafeError(res, error, 'Error subiendo el documento');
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
      return sendSafeError(res, error, 'Error eliminando el documento');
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
      return sendSafeError(res, error, 'Error añadiendo la anotación');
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
    if (!extensionMatchesMime(filename, contentType)) {
      return res.status(400).json({ error: 'La extensión del archivo no coincide con el tipo MIME indicado' });
    }
    if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) {
      return res.status(400).json({ error: 'Debe indicar el tamaño exacto del archivo en bytes' });
    }
    if (size > MAX_DOC_SIZE_BYTES) {
      return res.status(400).json({ error: 'El archivo excede el límite máximo permitido de 25 MB' });
    }

    const cleanName = sanitizeStorageSegment(path.basename(filename)) || 'documento';
    const storageFilename = `shared_${Date.now()}_${cleanName}`;
    const uploadUrl = await dataAdapter.getPresignedUploadUrl(storageFilename, contentType, 300, size);

    res.json({
      uploadUrl,
      storageFilename,
      contentType,
      expiresIn: 300,
    });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error generando la URL de subida compartida');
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
    return sendSafeError(
      res,
      error,
      'Error vinculando el documento compartido',
      error?.message?.includes('formato') ? 400 : 500
    );
  }
});

// Servicio seguro y autenticado de documentos desde Cloudflare R2 (vía Presigned GET URL)
const handleDocumentDownload = async (req: AuthenticatedRequest, res: any) => {
  try {
    const { filename } = req.params;
    const safeFilename = path.basename(String(filename || ''));
    if (
      !safeFilename ||
      !/^[a-zA-Z0-9._-]+$/.test(safeFilename) ||
      safeFilename.startsWith('_backups')
    ) {
      return res.status(400).send('Nombre de documento no válido');
    }

    const isAdmin = req.user?.rol === 'ADMINISTRADOR';
    const meta = await dataAdapter.headDocument(safeFilename);

    if (meta) {
      const contentType = meta.contentType || inferMimeTypeFromFilename(safeFilename);
      const isReferenced = await dataAdapter.isDocumentFileReferenced(safeFilename);

      if (!isReferenced) {
        if (!isAdmin) {
          return res.status(404).send('Documento no encontrado');
        }
        // Vista previa de borrador para administrador: exigir firma binaria válida
        const headerBuf = await dataAdapter.downloadDocumentRange(safeFilename, 0, 7);
        if (!ALLOWED_DOC_MIME_TYPES.has(contentType) || !headerBuf || !hasValidSignature(headerBuf, contentType)) {
          return res.status(404).send('Documento no encontrado');
        }
      }

      const wantsDownload = req.query.download === '1' || req.query.download === 'true';
      const requestedName =
        typeof req.query.name === 'string' && req.query.name.trim()
          ? path.basename(req.query.name.trim()).replace(/["\r\n]/g, '_')
          : safeFilename;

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
    const localDocsRoot = path.resolve(process.cwd(), 'uploads', 'documents');
    const localPath = path.resolve(localDocsRoot, safeFilename);
    if (localPath.startsWith(localDocsRoot + path.sep) && fs.existsSync(localPath)) {
      const isReferencedLocal = await dataAdapter.isDocumentFileReferenced(safeFilename);
      if (!isReferencedLocal && !isAdmin) {
        return res.status(404).send('Documento no encontrado');
      }
      const headerSafeName = safeFilename.replace(/["\r\n]/g, '_');
      res.setHeader('Content-Type', inferMimeTypeFromFilename(safeFilename));
      res.setHeader('Content-Disposition', `inline; filename="${headerSafeName}"`);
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

}
