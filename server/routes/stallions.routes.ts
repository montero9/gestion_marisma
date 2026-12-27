import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { Stallion } from '../../src/types/marisma.js';
import type { AuthenticatedRequest } from '../auth.js';
import { auditLog } from '../utils/routeHelpers.js';

export function registerStallionsRoutes(app: Express) {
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

}
