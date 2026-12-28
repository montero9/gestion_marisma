import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { Association, Owner } from '../../src/types/marisma.js';
import type { AuthenticatedRequest } from '../auth.js';
import { auditLog, sendSafeError } from '../utils/routeHelpers.js';

export function registerOwnersRoutes(app: Express) {
app.get('/api/owners', async (req, res) => {
  try {
    const { campana } = req.query as { campana?: string };
    const owners = await dataAdapter.getOwners(campana);
    res.json(owners);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error consultando los propietarios');
  }
});

app.post('/api/owners', async (req: AuthenticatedRequest, res) => {
  try {
    const o: Owner = req.body || {};
    if (typeof o.nombreCompleto !== 'string' || !o.nombreCompleto.trim()) {
      return res.status(400).json({ error: 'El nombre completo del ganadero es obligatorio.' });
    }
    o.id = o.id || `own-${Date.now()}`;
    const saved = await dataAdapter.saveOwner(o);
    await auditLog(req, 'ALTA', 'GANADERO', saved.id, { nombre: saved.nombreCompleto, dni: saved.dniCif });
    res.status(201).json(saved);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error guardando el propietario');
  }
});

app.put('/api/owners/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const o: Owner = req.body || {};
    if (typeof o.nombreCompleto !== 'string' || !o.nombreCompleto.trim()) {
      return res.status(400).json({ error: 'El nombre completo del ganadero es obligatorio.' });
    }
    o.id = req.params.id;
    const saved = await dataAdapter.saveOwner(o);
    await auditLog(req, 'MODIFICACION', 'GANADERO', saved.id, { nombre: saved.nombreCompleto });
    res.json(saved);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error actualizando el propietario');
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
    return sendSafeError(res, error, 'Error eliminando el propietario');
  }
});

app.get('/api/associations', async (_req, res) => {
  try {
    const associations = await dataAdapter.getAssociations();
    res.json(associations);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error consultando las asociaciones');
  }
});

app.post('/api/associations', async (req: AuthenticatedRequest, res) => {
  try {
    const a: Association = req.body || {};
    if (typeof a.nombre !== 'string' || !a.nombre.trim()) {
      return res.status(400).json({ error: 'El nombre de la asociación es obligatorio.' });
    }
    a.id = a.id || `asc-${Date.now()}`;
    const saved = await dataAdapter.saveAssociation(a);
    await auditLog(req, 'ALTA', 'ASOCIACION', saved.id, { nombre: saved.nombre, cif: saved.cif });
    res.status(201).json(saved);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error guardando la asociación');
  }
});

app.put('/api/associations/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const a: Association = req.body || {};
    if (typeof a.nombre !== 'string' || !a.nombre.trim()) {
      return res.status(400).json({ error: 'El nombre de la asociación es obligatorio.' });
    }
    a.id = req.params.id;
    const saved = await dataAdapter.saveAssociation(a);
    await auditLog(req, 'MODIFICACION', 'ASOCIACION', saved.id, { nombre: saved.nombre });
    res.json(saved);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error actualizando la asociación');
  }
});

app.delete('/api/associations/:id', async (req: AuthenticatedRequest, res) => {
  try {
    await dataAdapter.deleteAssociation(req.params.id);
    await auditLog(req, 'BAJA', 'ASOCIACION', req.params.id, {});
    res.json({ success: true, id: req.params.id });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error eliminando la asociación');
  }
});

}
