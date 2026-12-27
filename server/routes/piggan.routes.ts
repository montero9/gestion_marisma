import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import {
  getPigganAiConfig,
  savePigganAiConfig,
  testPigganAiConnection,
  extractPigganBatchWithAi,
  chatWithPigganAi,
} from '../services/pigganAiService.js';
import type {
  AnimalType,
  PigganAnimalRecord,
  PigganImportMeta,
} from '../../src/types/marisma.js';
import { requireAdmin, type AuthenticatedRequest } from '../auth.js';
import { auditLog } from '../utils/routeHelpers.js';

export function registerPigganRoutes(app: Express) {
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
}
