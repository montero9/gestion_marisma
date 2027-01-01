import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import { OdsExportService } from '../services/odsExportService.js';
import type { AuthenticatedRequest } from '../auth.js';
import { auditLog, sendSafeError } from '../utils/routeHelpers.js';

export function registerExportsRoutes(app: Express) {
const EXPORT_WINDOW_MS = 60 * 1000;
const EXPORT_MAX_PER_WINDOW = 10;
const exportRateBuckets = new Map<string, number[]>();

function checkExportRateLimit(userKey: string): boolean {
  const now = Date.now();
  const prev = (exportRateBuckets.get(userKey) || []).filter((ts) => now - ts < EXPORT_WINDOW_MS);
  if (prev.length >= EXPORT_MAX_PER_WINDOW) {
    exportRateBuckets.set(userKey, prev);
    return false;
  }
  prev.push(now);
  exportRateBuckets.set(userKey, prev);
  return true;
}

app.get('/api/export/equinos-ods', async (req: AuthenticatedRequest, res) => {
  try {
    const userKey = req.user?.id || String(req.ip || 'anon');
    if (!checkExportRateLimit(userKey)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({ error: 'Demasiadas exportaciones seguidas. Espere un minuto.' });
    }
    const campana = ((req.query.campana as string) || '2025-2026').trim();
    const safeFilenameCamp = campana.replace(/[^\w.-]/g, '_');
    const [animals, owners, movements, stallions] = await Promise.all([
      dataAdapter.getAnimals(campana, 'EQUINO'),
      dataAdapter.getOwners(campana),
      dataAdapter.getMovements(campana),
      dataAdapter.getStallions(campana),
    ]);

    const odsBuffer = await OdsExportService.generateEquinosWorkbook({
      campaign: campana,
      animals,
      owners,
      movements,
      stallions,
    });

    const filename = `CENSO_EQUINO_HINOJOS_${safeFilenameCamp}.ods`;
    await auditLog(req, 'EXPORTAR_ODS_EQUINOS', 'EXPORTACION', campana, { archivo: filename });
    res.setHeader('Content-Type', 'application/vnd.oasis.opendocument.spreadsheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(odsBuffer);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error generando el archivo ODS de equinos');
  }
});

app.get('/api/export/bovinos-ods', async (req: AuthenticatedRequest, res) => {
  try {
    const userKey = req.user?.id || String(req.ip || 'anon');
    if (!checkExportRateLimit(userKey)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({ error: 'Demasiadas exportaciones seguidas. Espere un minuto.' });
    }
    const campana = ((req.query.campana as string) || '2025-2026').trim();
    const safeFilenameCamp = campana.replace(/[^\w.-]/g, '_');
    const [animals, owners, saneamientoDates] = await Promise.all([
      dataAdapter.getAnimals(campana, 'BOVINO'),
      dataAdapter.getOwners(campana),
      dataAdapter.getCampaignSaneamiento(campana),
    ]);

    const odsBuffer = await OdsExportService.generateBovinosWorkbook({
      campaign: campana,
      animals,
      owners,
      saneamientoDates,
    });

    const filename = `CENSO_BOVINO_HINOJOS_${safeFilenameCamp}.ods`;
    await auditLog(req, 'EXPORTAR_ODS_BOVINOS', 'EXPORTACION', campana, { archivo: filename });
    res.setHeader('Content-Type', 'application/vnd.oasis.opendocument.spreadsheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(odsBuffer);
  } catch (error: any) {
    return sendSafeError(res, error, 'Error generando el archivo ODS de bovinos');
  }
});

}
