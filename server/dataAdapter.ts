import { usersRepo } from './repositories/users.repo.js';
import { settingsRepo } from './repositories/settings.repo.js';
import { storageRepo } from './repositories/storage.repo.js';
import { animalsRepo } from './repositories/animals.repo.js';
import { ownersRepo } from './repositories/owners.repo.js';
import { stallionsRepo } from './repositories/stallions.repo.js';
import { movementsRepo } from './repositories/movements.repo.js';
import { auditRepo } from './repositories/audit.repo.js';
import { entradasRepo } from './repositories/entradas.repo.js';
import { pigganRepo } from './repositories/piggan.repo.js';
import { campaignsAndBackupRepo } from './repositories/campaignsAndBackup.repo.js';

/**
 * Fachada unificada de acceso a datos (Supabase PostgreSQL + Cloudflare R2).
 * La lógica está dividida por dominio dentro de server/repositories/.
 */
export const dataAdapter = {
  ...usersRepo,
  ...settingsRepo,
  ...storageRepo,
  ...animalsRepo,
  ...ownersRepo,
  ...stallionsRepo,
  ...movementsRepo,
  ...auditRepo,
  ...entradasRepo,
  ...pigganRepo,
  ...campaignsAndBackupRepo,
};
