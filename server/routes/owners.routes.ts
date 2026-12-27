import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { Association, Owner } from '../../src/types/marisma.js';
import type { AuthenticatedRequest } from '../auth.js';
import { auditLog } from '../utils/routeHelpers.js';

export function registerOwnersRoutes(app: Express) {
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

}
