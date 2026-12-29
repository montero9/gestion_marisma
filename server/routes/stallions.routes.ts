import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { Stallion } from '../../src/types/marisma.js';
import type { AuthenticatedRequest } from '../auth.js';
import { auditLog, sendSafeError } from '../utils/routeHelpers.js';

export function registerStallionsRoutes(app: Express) {
app.get('/api/stallions', async (req, res) => {
  try {
    const { campana } = req.query as { campana?: string };
    const stallions = await dataAdapter.getStallions(campana);
    res.json(stallions);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error consultando los sementales');
  }
});

async function validateStallionSaneamientos(
  s: Stallion,
  existing?: Stallion | null
): Promise<string | null> {
  if (s.tipo !== 'BOVINO') {
    s.saneamiento1 = false;
    s.saneamiento2 = false;
    return null;
  }
  const markingS1 = Boolean(s.saneamiento1) && !existing?.saneamiento1;
  const markingS2 = Boolean(s.saneamiento2) && !existing?.saneamiento2;
  if (!markingS1 && !markingS2) return null;

  const dates = await dataAdapter.getCampaignSaneamiento(s.campana);
  if (markingS1 && !dates.saneamiento1Fecha) {
    return 'Debe establecer primero la fecha del 1º saneamiento en la campaña antes de marcar sementales.';
  }
  if (markingS2 && !dates.saneamiento2Fecha) {
    return 'Debe establecer primero la fecha del 2º saneamiento en la campaña antes de marcar sementales.';
  }
  return null;
}

app.post('/api/stallions', async (req: AuthenticatedRequest, res) => {
  try {
    const s: Stallion = req.body || {};
    if (s.tipo !== 'EQUINO' && s.tipo !== 'BOVINO') {
      return res.status(400).json({ error: 'La especie del semental debe ser EQUINO o BOVINO.' });
    }
    if (typeof s.campana !== 'string' || !s.campana.trim()) {
      return res.status(400).json({ error: 'La campaña del semental es obligatoria.' });
    }
    s.id = s.id || `stl-${Date.now()}`;
    const existing = await dataAdapter.getStallionById(s.id);
    const sanErr = await validateStallionSaneamientos(s, existing);
    if (sanErr) return res.status(400).json({ error: sanErr });
    const saved = await dataAdapter.saveStallion(s);
    await auditLog(req, 'ALTA', 'SEMENTAL', saved.id, { nombre: saved.nombre, propietario: saved.propietario });
    res.status(201).json(saved);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error guardando el semental');
  }
});

app.put('/api/stallions/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const s: Stallion = req.body || {};
    if (s.tipo !== 'EQUINO' && s.tipo !== 'BOVINO') {
      return res.status(400).json({ error: 'La especie del semental debe ser EQUINO o BOVINO.' });
    }
    if (typeof s.campana !== 'string' || !s.campana.trim()) {
      return res.status(400).json({ error: 'La campaña del semental es obligatoria.' });
    }
    s.id = req.params.id;
    const existing = await dataAdapter.getStallionById(s.id);
    const sanErr = await validateStallionSaneamientos(s, existing);
    if (sanErr) return res.status(400).json({ error: sanErr });
    const saved = await dataAdapter.saveStallion(s);
    await auditLog(req, 'MODIFICACION', 'SEMENTAL', saved.id, { nombre: saved.nombre });
    res.json(saved);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error actualizando el semental');
  }
});

app.patch('/api/stallions/:id/saneamiento', async (req: AuthenticatedRequest, res) => {
  try {
    const { saneamiento1, saneamiento2 } = req.body || {};
    const patch: { saneamiento1?: boolean; saneamiento2?: boolean } = {};
    if (typeof saneamiento1 === 'boolean') patch.saneamiento1 = saneamiento1;
    if (typeof saneamiento2 === 'boolean') patch.saneamiento2 = saneamiento2;
    if (patch.saneamiento1 === undefined && patch.saneamiento2 === undefined) {
      return res.status(400).json({ error: 'Debe indicar saneamiento1 o saneamiento2 como booleano.' });
    }
    // No se registra en audit_logs por cada clic en Modo Saneamiento para no purgar el historial de 30 entradas
    const updated = await dataAdapter.updateStallionSaneamiento(req.params.id, patch);
    res.json(updated);
  } catch (error: any) {
    const status = [400, 404, 409].includes(error?.statusCode) ? error.statusCode : 500;
    return sendSafeError(res, error, 'Error actualizando el saneamiento del semental', status);
  }
});

app.delete('/api/stallions/:id', async (req: AuthenticatedRequest, res) => {
  try {
    await dataAdapter.deleteStallion(req.params.id);
    await auditLog(req, 'BAJA', 'SEMENTAL', req.params.id, {});
    res.json({ success: true, id: req.params.id });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error eliminando el semental');
  }
});

}
