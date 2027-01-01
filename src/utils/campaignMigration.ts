import type { AnimalType } from '../types/marisma.js';

export interface StallionMigrationSortInput {
  tipo?: AnimalType | string;
  propietario?: string;
  assignedPropietario?: string;
  plazaNumero?: string;
  plaza_numero?: string;
  nombre?: string;
}

function getStallionNumber(code?: string): number {
  const match = String(code || '').match(/\d+/);
  return match ? parseInt(match[0], 10) : 0;
}

/**
 * Ordenación oficial de sementales al migrar de campaña:
 * 1º Por especie (EQUINO antes que BOVINO)
 * 2º Alfabéticamente por titular asignado
 * 3º Por número correlativo previo
 * 4º Por nombre alfabéticamente
 */
export function sortStallionsForMigration<T extends StallionMigrationSortInput>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const tipoA = a.tipo === 'BOVINO' ? 'BOVINO' : 'EQUINO';
    const tipoB = b.tipo === 'BOVINO' ? 'BOVINO' : 'EQUINO';
    if (tipoA !== tipoB) return tipoA === 'EQUINO' ? -1 : 1;

    const propA = (a.assignedPropietario ?? a.propietario ?? '').trim();
    const propB = (b.assignedPropietario ?? b.propietario ?? '').trim();
    const compOwner = propA.localeCompare(propB, 'es', { sensitivity: 'base' });
    if (compOwner !== 0) return compOwner;

    const numA = getStallionNumber(a.plazaNumero ?? a.plaza_numero);
    const numB = getStallionNumber(b.plazaNumero ?? b.plaza_numero);
    if (numA !== numB) return numA - numB;

    return (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' });
  });
}

export function formatStallionMigrationCode(tipo: AnimalType, index: number): string {
  const prefix = tipo === 'BOVINO' ? 'SEMB' : 'SEM';
  return `${prefix}${String(index).padStart(2, '0')}`;
}

export function assignProjectedStallionCodes<
  T extends StallionMigrationSortInput & { id?: string; sourceStallionId?: string }
>(list: T[]): Map<string, string> {
  const map = new Map<string, string>();
  const sorted = sortStallionsForMigration(list);
  let nextEq = 1;
  let nextBv = 1;

  for (const item of sorted) {
    const key = item.sourceStallionId || item.id;
    if (!key) continue;
    const tipo: AnimalType = item.tipo === 'BOVINO' ? 'BOVINO' : 'EQUINO';
    const idx = tipo === 'BOVINO' ? nextBv++ : nextEq++;
    map.set(key, formatStallionMigrationCode(tipo, idx));
  }

  return map;
}
