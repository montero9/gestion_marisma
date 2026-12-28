import express from 'express';
import dotenv from 'dotenv';
import {
  securityHeadersMiddleware,
  corsMiddleware,
  requireSameOriginCsrf,
  apiAuthGateMiddleware,
} from './middleware/security.js';
import { registerBootstrapRoutes } from './routes/bootstrap.routes.js';
import { registerAnimalsRoutes } from './routes/animals.routes.js';
import { registerDocumentsRoutes } from './routes/documents.routes.js';
import { registerOwnersRoutes } from './routes/owners.routes.js';
import { registerStallionsRoutes } from './routes/stallions.routes.js';
import { registerMovementsRoutes } from './routes/movements.routes.js';
import { registerCampaignsRoutes } from './routes/campaigns.routes.js';
import { registerAuthAndUsersRoutes } from './routes/authAndUsers.routes.js';
import { registerBackupRoutes } from './routes/backup.routes.js';
import { registerExportsRoutes } from './routes/exports.routes.js';
import { registerEntradasRoutes } from './routes/entradas.routes.js';
import { registerPigganRoutes } from './routes/piggan.routes.js';
import { sendSafeError } from './utils/routeHelpers.js';

dotenv.config();

const app = express();
if (Boolean(process.env.VERCEL) || process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}

// 1. Hardening, Cabeceras de Seguridad, CORS y Parseo de Cargas
app.disable('x-powered-by');
app.use(securityHeadersMiddleware);
app.use(corsMiddleware);
// Límite estricto de carga JSON en endpoints de autenticación antes del parser global de 10mb
app.use('/api/auth', express.json({ limit: '16kb' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// 2. Protección CSRF y Puerta de Autenticación / Autorización en /api
app.use('/api', requireSameOriginCsrf);
app.use('/api', apiAuthGateMiddleware);

// 3. Registro ordenado de módulos de rutas
registerBootstrapRoutes(app);
registerAnimalsRoutes(app);
registerDocumentsRoutes(app);
registerOwnersRoutes(app);
registerStallionsRoutes(app);
registerMovementsRoutes(app);
registerCampaignsRoutes(app);
registerAuthAndUsersRoutes(app);
registerBackupRoutes(app);
registerExportsRoutes(app);
registerEntradasRoutes(app);
registerPigganRoutes(app);

// 4. Middleware global para manejo seguro de errores de Express y Multer
app.use((err: any, _req: any, res: any, next: any) => {
  if (err) {
    console.error('[EXPRESS ERROR]:', err.message || err);
    const status =
      typeof err?.status === 'number'
        ? err.status
        : typeof err?.statusCode === 'number'
        ? err.statusCode
        : 400;
    const isMulterOrBodyError =
      err?.name === 'MulterError' ||
      err?.type === 'entity.too.large' ||
      err?.type === 'entity.parse.failed';
    if (isMulterOrBodyError) {
      const msg =
        err?.type === 'entity.too.large'
          ? 'La solicitud excede el tamaño máximo permitido'
          : err?.type === 'entity.parse.failed'
          ? 'El formato JSON enviado no es válido'
          : err?.message || 'Error procesando el archivo adjunto';
      return res.status(status >= 400 && status < 500 ? status : 400).json({ error: msg });
    }
    return sendSafeError(res, err, 'Error procesando la solicitud', status);
  }
  next();
});

export { app };
export default function handler(req: any, res: any) {
  return app(req, res);
}
