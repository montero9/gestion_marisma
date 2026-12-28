import path from 'node:path';
import type express from 'express';
import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import { generateEntradaXlsx, buildEntradaXlsxFilename } from '../services/xlsxEntradasService.js';
import {
  sendEntradaEmail,
  testSmtpConnection,
  getSmtpConfig,
  encryptPassword,
  isSafeSmtpHost,
  isAllowedSmtpPort,
} from '../services/emailService.js';
import type {
  Animal,
  AnimalDocument,
  EntradaRemesa,
  SmtpConfig,
  User,
} from '../../src/types/marisma.js';
import { requireAdmin, type AuthenticatedRequest } from '../auth.js';
import {
  auditLog,
  sendSafeError,
  extensionMatchesMime,
  ALLOWED_DOC_MIME_TYPES,
  MAX_DOC_SIZE_BYTES,
  formatFileSize,
  getTodayDDMMYYYY,
  sanitizeStorageSegment,
  uploadMemory,
  hasValidSignature,
  verifyUploadedR2Signature,
} from '../utils/routeHelpers.js';

export function registerEntradasRoutes(app: Express) {
app.get('/api/entradas', async (req: AuthenticatedRequest, res) => {
  try {
    const campana = (req.query.campana as string) || undefined;
    const remesas = await dataAdapter.getEntradasRemesas(campana);
    res.json(remesas);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error consultando las remesas de entrada');
  }
});

// Detalle de remesa
app.get('/api/entradas/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const remesa = await dataAdapter.getEntradaRemesaById(req.params.id);
    if (!remesa) return res.status(404).json({ error: 'Remesa de entrada no encontrada' });
    res.json(remesa);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error consultando la remesa de entrada');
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
    return sendSafeError(res, error, 'Error guardando la remesa de entrada');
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
    return sendSafeError(res, error, 'Error eliminando la remesa de entrada');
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
    return sendSafeError(res, error, 'Error generando el archivo XLSX de entrada');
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

    // BLOQUEO ATÓMICO PREVENTIVO (CAS): evita doble envío concurrente
    const lockAcquired = await dataAdapter.acquireEntradaSendingLock(remesa.id);
    if (!lockAcquired) {
      return res.status(409).json({
        error: 'La remesa ya se está enviando a Doñana en este momento. Por favor, espere unos segundos a que finalice el proceso.',
      });
    }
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
      await dataAdapter.revertEntradaSendingLock(remesa.id, previousEstado).catch((revErr) => {
        console.error('Error al revertir estado de remesa:', revErr);
      });
      throw sendError;
    }
  } catch (error: any) {
    return sendSafeError(res, error, 'Error enviando la remesa por correo electrónico');
  }
});

async function registerUploadedGuia(
  req: AuthenticatedRequest,
  params: {
    storageFilename: string;
    originalName: string;
    fileSize: number;
    animalId?: string;
    remesaId?: string;
    campana?: string;
    plazaNumero?: string;
    chip?: string;
  }
) {
  const { storageFilename, originalName, fileSize, animalId, remesaId, campana, plazaNumero, chip } = params;
  const sizeStr = formatFileSize(fileSize);
  const docUrl = `/uploads/documents/${storageFilename}`;
  const docId = `guia-${Date.now()}`;

  // Determinar la campaña efectiva de la remesa para evitar cruces con campañas anteriores
  let effectiveCampaign = typeof campana === 'string' ? campana.trim() : '';
  if (!effectiveCampaign && remesaId) {
    const remesa = await dataAdapter.getEntradaRemesaById(String(remesaId));
    effectiveCampaign = remesa?.campana?.trim() || '';
  }

  let directAnimal: Animal | null = null;
  if (animalId) {
    directAnimal = await dataAdapter.getAnimalById(animalId);
    if (directAnimal && !effectiveCampaign) {
      effectiveCampaign = (directAnimal.campana || '').trim();
    }
  }

  // Si el animal existe en el censo, agregar la guía a su expediente en Documentación Adjunta
  // SIN modificar fecha_ultima_revision ni estado_presencia
  const animalsToUpdate: Animal[] = [];
  if (directAnimal && (!effectiveCampaign || directAnimal.campana === effectiveCampaign)) {
    animalsToUpdate.push(directAnimal);
  } else if (effectiveCampaign && (chip || plazaNumero)) {
    const campaignAnimals = await dataAdapter.getAnimals(effectiveCampaign);
    const cleanChip = typeof chip === 'string' ? chip.trim().toUpperCase() : '';
    const cleanPlaza = typeof plazaNumero === 'string' ? plazaNumero.trim().toUpperCase() : '';

    let matches: Animal[] = [];
    if (cleanChip) {
      matches = campaignAnimals.filter(
        (a) => a.identificacion1 && a.identificacion1.trim().toUpperCase() === cleanChip
      );
    }
    if (matches.length === 0 && cleanPlaza) {
      matches = campaignAnimals.filter(
        (a) => a.plazaNumero && a.plazaNumero.trim().toUpperCase() === cleanPlaza
      );
    }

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
    if (!extensionMatchesMime(filename, contentType)) {
      return res.status(400).json({ error: 'La extensión del archivo no coincide con el tipo MIME indicado' });
    }
    if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) {
      return res.status(400).json({ error: 'Debe indicar el tamaño exacto del archivo en bytes' });
    }
    if (size > MAX_DOC_SIZE_BYTES) {
      return res.status(400).json({ error: 'El archivo excede el límite máximo permitido de 25 MB' });
    }

    const cleanName = sanitizeStorageSegment(path.basename(filename)) || 'guia';
    const cleanAnimal = sanitizeStorageSegment(animalId || 'externo') || 'externo';
    const storageFilename = `guia_${cleanAnimal}_${Date.now()}_${cleanName}`;
    const uploadUrl = await dataAdapter.getPresignedUploadUrl(storageFilename, contentType, 300, size);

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
    const { storageFilename, originalName, contentType, size, animalId, remesaId, campana, plazaNumero, chip } = req.body || {};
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
      remesaId,
      campana,
      plazaNumero,
      chip,
    });

    res.status(201).json(result);
  } catch (error: any) {
    return sendSafeError(
      res,
      error,
      'Error confirmando la guía de traslado',
      error?.message?.includes('formato') ? 400 : 500
    );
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
    if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
      return res.status(400).json({ error: 'Ruta de documento no válida' });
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
    return sendSafeError(res, error, 'Error limpiando la guía de traslado');
  }
});

// Subir Guía de Traslado para un animal en una entrada (fallback legacy < 4.5 MB)
app.post('/api/entradas/upload-guia', uploadMemory.single('file'), async (req: AuthenticatedRequest, res) => {
  try {
    const file = req.file;
    const { animalId, remesaId, campana, plazaNumero, chip } = req.body;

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
      remesaId,
      campana,
      plazaNumero,
      chip,
    });

    res.status(201).json(result);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error subiendo la guía de traslado');
  }
});

// Obtener historial de autorizaciones de entrada de un animal concreto
app.get('/api/entradas/animal/:animalId', async (req: AuthenticatedRequest, res) => {
  try {
    const list = await dataAdapter.getEntradasByAnimalId(req.params.animalId);
    res.json(list);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error consultando el historial de entradas del animal');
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
    return sendSafeError(res, error, 'Error obteniendo la configuración SMTP');
  }
});

app.post('/api/settings/smtp', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const { host, port, secure, user, pass, fromName, destinatarios, bcc } = req.body || {};
    const storedSmtp = await getSmtpConfig();

    const effectiveHost = host !== undefined ? String(host).trim() : (storedSmtp.host || '').trim();
    const effectivePort =
      port !== undefined && String(port).trim() !== ''
        ? Number(port)
        : Number(storedSmtp.port || 587);
    const effectiveUser = user !== undefined ? String(user).trim() : (storedSmtp.user || '').trim();

    if (effectiveHost && !isSafeSmtpHost(effectiveHost)) {
      return res.status(400).json({ error: 'El servidor SMTP especificado no es una dirección externa válida o está restringida.' });
    }
    if (port !== undefined && String(port).trim() !== '' && !isAllowedSmtpPort(effectivePort)) {
      return res.status(400).json({ error: 'El puerto SMTP no está permitido. Use 25, 465, 587 o 2525.' });
    }

    const hasExplicitNewPass = Boolean(pass && pass !== '••••••••' && pass !== '********');
    const destinationChanged =
      effectiveHost.toLowerCase() !== (storedSmtp.host || '').trim().toLowerCase() ||
      effectivePort !== Number(storedSmtp.port || 587) ||
      effectiveUser.toLowerCase() !== (storedSmtp.user || '').trim().toLowerCase();

    if (destinationChanged && !hasExplicitNewPass && storedSmtp.pass) {
      return res.status(400).json({
        error: 'Por seguridad, debe introducir nuevamente la contraseña SMTP al cambiar el servidor, puerto o usuario.',
      });
    }

    if (host !== undefined) await dataAdapter.setSetting('entradas_smtp_host', effectiveHost);
    if (port !== undefined) await dataAdapter.setSetting('entradas_smtp_port', String(effectivePort));
    if (secure !== undefined) await dataAdapter.setSetting('entradas_smtp_secure', String(Boolean(secure)));
    if (user !== undefined) await dataAdapter.setSetting('entradas_smtp_user', effectiveUser);
    if (hasExplicitNewPass) {
      const encrypted = encryptPassword(String(pass).trim());
      await dataAdapter.setSetting('entradas_smtp_pass', encrypted);
    }
    if (fromName !== undefined) await dataAdapter.setSetting('entradas_smtp_from_name', String(fromName).trim());
    if (destinatarios !== undefined) await dataAdapter.setSetting('entradas_email_destinatarios', String(destinatarios).trim());
    if (bcc !== undefined) await dataAdapter.setSetting('entradas_email_bcc', String(bcc).trim());

    await auditLog(req, 'MODIFICACION', 'SISTEMA', 'config-smtp', {
      host: effectiveHost,
      port: effectivePort,
      user: effectiveUser,
      destinatarios,
      bcc,
    });

    res.json({ success: true });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error guardando la configuración SMTP');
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
    return sendSafeError(res, error, 'Error probando la conexión SMTP', 400);
  }
});

}
