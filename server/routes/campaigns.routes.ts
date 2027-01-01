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
    const {
      nombre,
      cloneFromCampaign,
      selectedOwners,
      selectedAnimals,
      selectedStallions,
      setActiveImmediately,
    } = req.body || {};
    if (typeof nombre !== 'string' || !nombre.trim()) {
      return res.status(400).json({ error: 'El nombre es obligatorio' });
    }

    const result = await dataAdapter.createCampaignWithMigration({
      nombre: nombre.trim(),
      cloneFromCampaign,
      selectedOwners,
      selectedAnimals,
      selectedStallions,
      setActiveImmediately,
    });

    await auditLog(req, 'NUEVA_CAMPANA', 'CAMPANA', nombre.trim(), {
      origen: cloneFromCampaign || 'Nueva desde cero',
      totalAnimales: result.animalsCount,
      totalPropietarios: result.ownersCount,
      totalSementales: result.stallionsCount,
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

app.put('/api/campaigns/:nombre/saneamientos', async (req: AuthenticatedRequest, res) => {
  try {
    const campana = req.params.nombre;
    const { saneamiento1Fecha, saneamiento2Fecha, clearMarked } = req.body || {};
    const updated = await dataAdapter.updateCampaignSaneamientos(
      campana,
      {
        saneamiento1Fecha,
        saneamiento2Fecha,
      },
      { clearMarked: Boolean(clearMarked) }
    );
    await auditLog(req, 'MODIFICACION', 'CAMPANA', campana, {
      saneamiento1Fecha: updated.saneamiento1Fecha,
      saneamiento2Fecha: updated.saneamiento2Fecha,
      clearedCount1: updated.clearedCount1,
      clearedCount2: updated.clearedCount2,
    });
    res.json({ campana, ...updated });
  } catch (error: any) {
    const status = [400, 404, 409].includes(error?.statusCode) ? error.statusCode : 500;
    return sendSafeError(res, error, 'Error actualizando fechas de saneamiento de la campaña', status);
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

app.put('/api/campaigns/:nombre', async (req: AuthenticatedRequest, res) => {
  try {
    const { nuevoNombre } = req.body || {};
    if (typeof nuevoNombre !== 'string' || !nuevoNombre.trim()) {
      return res.status(400).json({ error: 'El nuevo nombre de la campaña es obligatorio.' });
    }
    const result = await dataAdapter.renameCampaign(req.params.nombre, nuevoNombre);
    await auditLog(req, 'RENOMBRAR_CAMPANA', 'CAMPANA', result.nuevoNombre, {
      nombreAnterior: result.oldName,
      nombreNuevo: result.nuevoNombre,
      propietariosActualizados: result.ownersUpdated,
      animalesActualizados: result.animalsUpdated,
      sementalesActualizados: result.stallionsUpdated,
      movimientosActualizados: result.movementsUpdated,
      entradasActualizadas: result.entradasUpdated,
      usuariosActualizados: result.usersUpdated,
    });
    res.json({ success: true, ...result });
  } catch (error: any) {
    const status = [400, 404, 409].includes(error?.statusCode) ? error.statusCode : 500;
    return sendSafeError(res, error, 'Error renombrando la campaña', status);
  }
});

}
