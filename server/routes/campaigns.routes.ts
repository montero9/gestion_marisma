import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { AuthenticatedRequest } from '../auth.js';
import { auditLog } from '../utils/routeHelpers.js';

export function registerCampaignsRoutes(app: Express) {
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
    const result = await dataAdapter.deleteCampaign(req.params.nombre);
    await auditLog(req, 'ELIMINAR_CAMPANA', 'CAMPANA', req.params.nombre, {
      nuevaCampanaActiva: result.nuevaCampanaActiva,
    });
    res.json({ success: true, nuevaCampanaActiva: result.nuevaCampanaActiva });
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

}
