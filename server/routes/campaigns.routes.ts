import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { AuthenticatedRequest } from '../auth.js';
import { auditLog, sendSafeError } from '../utils/routeHelpers.js';

export function registerCampaignsRoutes(app: Express) {
app.get('/api/campaigns', async (_req, res) => {
  try {
    const campaigns = await dataAdapter.getCampaigns();
    res.json(campaigns);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error consultando las campañas');
  }
});

app.post('/api/campaigns', async (req: AuthenticatedRequest, res) => {
  try {
    const { nombre, cloneFromCampaign, selectedOwners, selectedAnimals, setActiveImmediately } = req.body || {};
    if (typeof nombre !== 'string' || !nombre.trim()) {
      return res.status(400).json({ error: 'El nombre es obligatorio' });
    }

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
    return sendSafeError(res, error, 'Error creando la campaña');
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
    return sendSafeError(res, error, 'Error eliminando la campaña');
  }
});

app.put('/api/campaigns/active', async (req: AuthenticatedRequest, res) => {
  try {
    const { campana } = req.body || {};
    if (typeof campana !== 'string' || !campana.trim()) {
      return res.status(400).json({ error: 'Campaña no especificada' });
    }
    const cleanCampana = campana.trim();
    const campaigns = await dataAdapter.getCampaigns();
    if (!campaigns.includes(cleanCampana)) {
      return res.status(404).json({ error: 'La campaña especificada no existe.' });
    }
    await dataAdapter.setSetting('active_campaign', cleanCampana);
    await auditLog(req, 'MODIFICACION', 'CONFIGURACION', 'active_campaign', { campana: cleanCampana });
    res.json({ success: true, activeCampaign: cleanCampana });
  } catch (error: any) {
    return sendSafeError(res, error, 'Error actualizando la campaña activa');
  }
});

}
