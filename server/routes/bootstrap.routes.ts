import type { Express } from 'express';
import { dataAdapter } from '../dataAdapter.js';
import type { AuthenticatedRequest } from '../auth.js';

export function registerBootstrapRoutes(app: Express) {
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    server: 'Sistema Ganadero Marisma de Hinojos API',
    database: 'Supabase PostgreSQL + Cloudflare R2',
  });
});

// ==========================================
// 2. BOOTSTRAP INICIAL
// ==========================================
app.get('/api/bootstrap', async (req: AuthenticatedRequest, res) => {
  try {
    const isAdmin = req.user?.rol === 'ADMINISTRADOR';
    const rawScope = String(req.query.scope || '').trim().toLowerCase();
    const scope: 'active' | 'all' = rawScope === 'all' ? 'all' : 'active';
    let campana = typeof req.query.campana === 'string' ? req.query.campana.trim() : '';

    if (!campana && req.user?.id) {
      const dbUser = await dataAdapter.getUserById(req.user.id);
      if (dbUser?.campana_activa) {
        campana = String(dbUser.campana_activa).trim();
      }
    }

    const data = await dataAdapter.getBootstrap(isAdmin, {
      campana: campana || undefined,
      scope,
    });
    res.json(data);
  } catch (error: any) {
    console.error('Error en /api/bootstrap:', error);
    res.status(500).json({ error: error.message || 'Error al obtener datos iniciales' });
  }
});

// Búsqueda histórica ligera en campañas anteriores (evita descargar todo el histórico)
app.get('/api/lookup/historical', async (req: AuthenticatedRequest, res) => {
  try {
    const rawType = String(req.query.type || '').trim().toLowerCase();
    const identifier = String(req.query.identifier || '').trim();
    const excludeCampana =
      typeof req.query.excludeCampana === 'string' ? req.query.excludeCampana.trim() : undefined;

    if (!['animal', 'owner', 'stallion'].includes(rawType)) {
      return res.status(400).json({ error: 'Tipo de búsqueda inválido (use animal, owner o stallion)' });
    }
    if (!identifier) {
      return res.json({ record: null });
    }

    const record = await dataAdapter.lookupHistorical({
      type: rawType as 'animal' | 'owner' | 'stallion',
      identifier,
      excludeCampana,
    });
    res.json({ record });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

}
