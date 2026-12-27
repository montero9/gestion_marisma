import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import { OdsExportService } from '../services/odsExportService.js';
import type { AuthenticatedRequest } from '../auth.js';
import { auditLog } from '../utils/routeHelpers.js';

export function registerExportsRoutes(app: Express) {
app.get('/api/export/equinos-ods', async (req: AuthenticatedRequest, res) => {
  try {
    const campanaRaw = (req.query.campana as string) || '2025-2026';
    const campana = campanaRaw.replace(/[^\w.-]/g, '_');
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

    const filename = `CENSO_EQUINO_HINOJOS_${campana}.ods`;
    res.setHeader('Content-Type', 'application/vnd.oasis.opendocument.spreadsheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(odsBuffer);
  } catch (error: any) {
    console.error('Error generando ODS Equinos:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/export/bovinos-ods', async (req: AuthenticatedRequest, res) => {
  try {
    const campanaRaw = (req.query.campana as string) || '2025-2026';
    const campana = campanaRaw.replace(/[^\w.-]/g, '_');
    const [animals, owners] = await Promise.all([
      dataAdapter.getAnimals(campana, 'BOVINO'),
      dataAdapter.getOwners(campana),
    ]);

    const odsBuffer = await OdsExportService.generateBovinosWorkbook({
      campaign: campana,
      animals,
      owners,
    });

    const filename = `CENSO_BOVINO_HINOJOS_${campana}.ods`;
    res.setHeader('Content-Type', 'application/vnd.oasis.opendocument.spreadsheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(odsBuffer);
  } catch (error: any) {
    console.error('Error generando ODS Bovinos:', error);
    res.status(500).json({ error: error.message });
  }
});

}
