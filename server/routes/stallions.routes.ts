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
    const saved = await dataAdapter.saveStallion(s);
    await auditLog(req, 'MODIFICACION', 'SEMENTAL', saved.id, { nombre: saved.nombre });
    res.json(saved);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error actualizando el semental');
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
