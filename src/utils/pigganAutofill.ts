import { Animal, AnimalType, Owner, PigganAnimalRecord } from '../types/marisma';
import { CAPAS_PELAJES } from '../constants/capas';
import { normalizeDni, normalizeIdentifier, normalizeName } from './pigganComparison';

function stripAccents(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const CAPAS_NORMALIZED_MAP: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const capa of CAPAS_PELAJES) {
    if (capa === '---------') continue;
    map.set(stripAccents(capa), capa);
  }
  return map;
})();

const FEMININE_TO_MASCULINE_COAT_WORDS: Record<string, string> = {
  ALAZANA: 'ALAZAN',
  ALBINA: 'ALBINO',
  ALOBUNADA: 'ALOBUNADO',
  APIZARRADA: 'APIZARRADO',
  ATRUCHADA: 'ATRUCHADO',
  AZULADA: 'AZULADO',
  BAYA: 'BAYO',
  BLANCA: 'BLANCO',
  CABALLUNA: 'CABALLUNO',
  CAPINA: 'CAPINO',
  CASTANA: 'CASTANO',
  CEBRADA: 'CEBRADO',
  CEBRUNA: 'CEBRUNO',
  CERVUNA: 'CERVUNO',
  CLARA: 'CLARO',
  CLASICA: 'CLASICO',
  COLORADA: 'COLORADO',
  CREMELLA: 'CREMELLO',
  DORADA: 'DORADO',
  ENCENDIDA: 'ENCENDIDO',
  GATEADA: 'GATEADO',
  GRULLA: 'GRULLO',
  ISABELA: 'ISABELO',
  LOBERA: 'LOBERO',
  MANCHADA: 'MANCHADO',
  MELADA: 'MELADO',
  MORCILLA: 'MORCILLO',
  MOSQUEADA: 'MOSQUEADO',
  NEGRA: 'NEGRO',
  OSCURA: 'OSCURO',
  OVERA: 'OVERO',
  PALOMINA: 'PALOMINO',
  PECENA: 'PECENO',
  PERLINA: 'PERLINO',
  PIA: 'PIO',
  PLATEADA: 'PLATEADO',
  RATONERA: 'RATONERO',
  RETINTA: 'RETINTO',
  RODADA: 'RODADO',
  ROJA: 'ROJO',
  ROSILLA: 'ROSILLO',
  RUANA: 'RUANO',
  SABINA: 'SABINO',
  SUCIA: 'SUCIO',
  TOBIANA: 'TOBIANO',
  TORDA: 'TORDO',
  TOSTADA: 'TOSTADO',
  VINOSA: 'VINOSO',
  ZAINA: 'ZAINO',
};

/**
 * Normaliza la descripción de capa/pelaje proveniente de PIGGAN Equino
 * al catálogo oficial de `CAPAS_PELAJES` (p. ej. "CASTAÑA" -> "CASTAÑO").
 * Si no encuentra equivalencia exacta, devuelve el texto en mayúsculas.
 */
export function normalizePigganCapa(rawCapa?: string): string {
  const clean = (rawCapa || '').trim();
  if (!clean) return '';

  const stripped = stripAccents(clean);
  const direct = CAPAS_NORMALIZED_MAP.get(stripped);
  if (direct) return direct;

  const convertedWords = stripped
    .split(' ')
    .map((word) => FEMININE_TO_MASCULINE_COAT_WORDS[word] || word)
    .join(' ');
  const convertedMatch = CAPAS_NORMALIZED_MAP.get(convertedWords);
  if (convertedMatch) return convertedMatch;

  return clean.toUpperCase();
}

/**
 * Normaliza fechas tipo DD/MM/AA, DD-MM-YYYY o YYYY-MM-DD a DD/MM/YYYY.
 */
export function normalizePigganDate(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-');
    return `${d}/${m}/${y}`;
  }
  const parts = trimmed.split(/[/-]/);
  if (parts.length === 3) {
    const day = parts[0].padStart(2, '0');
    const month = parts[1].padStart(2, '0');
    let year = parts[2];
    if (year.length === 2) {
      const n = parseInt(year, 10);
      year = n >= 50 ? `19${year}` : `20${year}`;
    }
    if (/^\d{2}$/.test(day) && /^\d{2}$/.test(month) && /^\d{4}$/.test(year)) {
      return `${day}/${month}/${year}`;
    }
  }
  return trimmed;
}

function getSortedNameTokens(raw?: string): string[] {
  const norm = normalizeName(raw);
  if (!norm) return [];
  return norm.split(' ').filter(Boolean).sort();
}

/**
 * Busca el propietario equivalente en una lista de ganaderos:
 * 1) Por DNI/CIF normalizado (coincidencia exacta).
 * 2) Por nombre completo normalizado (coincidencia exacta).
 * 3) Por conjunto de palabras del nombre (solo si hay 1 coincidencia única),
 *    para tolerar formatos "APELLIDOS, NOMBRE" vs "NOMBRE APELLIDOS".
 */
export function findMatchingOwnerForPiggan(
  record: Pick<PigganAnimalRecord, 'propietarioDniCif' | 'propietarioNombre'>,
  ownersList: Owner[]
): Owner | null {
  const targetDni = normalizeDni(record.propietarioDniCif);
  if (targetDni) {
    const byDni = ownersList.find((o) => normalizeDni(o.dniCif) === targetDni);
    if (byDni) return byDni;
  }

  const targetName = normalizeName(record.propietarioNombre);
  if (!targetName) return null;

  const byExactName = ownersList.find((o) => normalizeName(o.nombreCompleto) === targetName);
  if (byExactName) return byExactName;

  const targetTokens = getSortedNameTokens(record.propietarioNombre);
  if (targetTokens.length >= 2) {
    const targetKey = targetTokens.join(' ');
    const tokenMatches = ownersList.filter((o) => {
      const ownerTokens = getSortedNameTokens(o.nombreCompleto);
      return ownerTokens.length === targetTokens.length && ownerTokens.join(' ') === targetKey;
    });
    if (tokenMatches.length === 1) return tokenMatches[0];
  }

  return null;
}

/**
 * Busca un animal en los registros de PIGGAN por identificación principal (y secundaria en equino).
 */
export function findPigganMatchByIdentifiers(
  records: PigganAnimalRecord[],
  tipo: AnimalType,
  identificacion1: string,
  identificacion2?: string
): PigganAnimalRecord | null {
  const normId1 = normalizeIdentifier(identificacion1);
  if (normId1.length >= 4) {
    const byPrincipal = records.find(
      (r) => normalizeIdentifier(r.identificadorPrincipal) === normId1
    );
    if (byPrincipal) return byPrincipal;
  }

  if (tipo === 'EQUINO') {
    const normId2 = normalizeIdentifier(identificacion2);
    if (normId2.length >= 4) {
      const bySecundario = records.find(
        (r) => normalizeIdentifier(r.identificadorSecundario) === normId2
      );
      if (bySecundario) return bySecundario;
    }
  }

  return null;
}

export interface PigganPartialMatchResult {
  items: PigganAnimalRecord[];
  totalCount: number;
  query: string;
}

/**
 * Busca coincidencias parciales (priorizando los últimos dígitos / sufijo)
 * en los registros de PIGGAN cuando no existe una coincidencia exacta.
 */
export function findPigganPartialMatches(
  records: PigganAnimalRecord[],
  tipo: AnimalType,
  identificacion1: string,
  identificacion2?: string,
  excludeCurrentCampaignChips?: Set<string>,
  limit = 6
): PigganPartialMatchResult {
  const normId1 = normalizeIdentifier(identificacion1);
  const normId2 = tipo === 'EQUINO' ? normalizeIdentifier(identificacion2) : '';
  const query = normId1.length >= 4 ? normId1 : normId2.length >= 4 ? normId2 : '';

  if (!query || records.length === 0) {
    return { items: [], totalCount: 0, query: '' };
  }

  const endsWithMatches: PigganAnimalRecord[] = [];
  const containsMatches: PigganAnimalRecord[] = [];

  for (const r of records) {
    const p1 = normalizeIdentifier(r.identificadorPrincipal);
    const p2 = tipo === 'EQUINO' ? normalizeIdentifier(r.identificadorSecundario) : '';

    if (excludeCurrentCampaignChips && p1 && excludeCurrentCampaignChips.has(p1)) {
      continue;
    }

    const matchP1End = p1.endsWith(query);
    const matchP2End = p2.length > 0 && p2.endsWith(query);
    if (matchP1End || matchP2End) {
      endsWithMatches.push(r);
      continue;
    }

    const matchP1Sub = p1.includes(query);
    const matchP2Sub = p2.length > 0 && p2.includes(query);
    if (matchP1Sub || matchP2Sub) {
      containsMatches.push(r);
    }
  }

  const all = [...endsWithMatches, ...containsMatches];
  return {
    items: all.slice(0, limit),
    totalCount: all.length,
    query,
  };
}

export interface ExistingAnimalPartialMatchResult {
  items: Animal[];
  totalCount: number;
  query: string;
}

/**
 * Busca coincidencias parciales en la campaña actual (misma especie),
 * priorizando los que terminan por las cifras introducidas (≥ 4 caracteres).
 */
export function findCurrentCampaignPartialMatches(
  existingAnimals: Animal[],
  campana: string,
  tipo: AnimalType,
  identificacion1: string,
  identificacion2?: string,
  excludeId?: string,
  limit = 6
): ExistingAnimalPartialMatchResult {
  const normId1 = normalizeIdentifier(identificacion1);
  const normId2 = tipo === 'EQUINO' ? normalizeIdentifier(identificacion2) : '';
  const query = normId1.length >= 4 ? normId1 : normId2.length >= 4 ? normId2 : '';

  if (!query || existingAnimals.length === 0) {
    return { items: [], totalCount: 0, query: '' };
  }

  const endsWithMatches: Animal[] = [];
  const containsMatches: Animal[] = [];

  for (const a of existingAnimals) {
    if (excludeId && a.id === excludeId) continue;
    if (a.esPlazaVacante || a.estadoPresencia === 'PLAZA_VACANTE') continue;
    if (a.campana !== campana || a.tipo !== tipo) continue;

    const p1 = normalizeIdentifier(a.identificacion1);
    const p2 = tipo === 'EQUINO' ? normalizeIdentifier(a.identificacion2) : '';

    if (p1.endsWith(query) || (p2.length > 0 && p2.endsWith(query))) {
      endsWithMatches.push(a);
      continue;
    }
    if (p1.includes(query) || (p2.length > 0 && p2.includes(query))) {
      containsMatches.push(a);
    }
  }

  const all = [...endsWithMatches, ...containsMatches];
  return {
    items: all.slice(0, limit),
    totalCount: all.length,
    query,
  };
}

/**
 * Busca un animal en otra campaña distinta a `campana` por identificador principal normalizado.
 */
export function findHistoricalAnimalByIdentifier(
  existingAnimals: Animal[],
  campana: string,
  identificacion1: string,
  excludeId?: string
): Animal | null {
  const normId1 = normalizeIdentifier(identificacion1);
  if (normId1.length < 4) return null;
  return (
    existingAnimals.find((a) => {
      if (excludeId && a.id === excludeId) return false;
      if (a.esPlazaVacante) return false;
      if (a.campana === campana) return false;
      return normalizeIdentifier(a.identificacion1) === normId1;
    }) || null
  );
}

/**
 * Busca si un identificador principal ya existe en la campaña activa actual.
 */
export function findCurrentCampaignAnimalByIdentifier(
  existingAnimals: Animal[],
  campana: string,
  identificacion1: string,
  excludeId?: string
): Animal | null {
  const normId1 = normalizeIdentifier(identificacion1);
  if (normId1.length < 4) return null;
  return (
    existingAnimals.find((a) => {
      if (excludeId && a.id === excludeId) return false;
      if (a.esPlazaVacante) return false;
      if (a.campana !== campana) return false;
      return normalizeIdentifier(a.identificacion1) === normId1;
    }) || null
  );
}

export interface CorePigganFields {
  identificacion1: string;
  identificacion2: string;
  nombreAnimal: string;
  sexo: 'H' | 'M' | '';
  fechaNacimiento: string;
  capa: string;
}

/**
 * Extrae exclusivamente los campos principales permitidos del animal desde PIGGAN
 * (sin datos secundarios como madre, explotación de nacimiento, vacunas, etc.).
 */
export function getCorePigganFields(record: PigganAnimalRecord, tipo: AnimalType): CorePigganFields {
  const id1 = (record.identificadorPrincipal || '').trim().toUpperCase();
  const id2 = tipo === 'EQUINO' ? (record.identificadorSecundario || '').trim().toUpperCase() : '';
  const nombreAnimal = tipo === 'EQUINO' ? (record.nombre || '').trim().toUpperCase() : '';
  const sexo: 'H' | 'M' | '' =
    record.sexo === 'H' || record.sexo === 'M' ? record.sexo : '';
  const fechaNacimiento = normalizePigganDate(record.fechaNacimiento);
  const capa = tipo === 'EQUINO' ? normalizePigganCapa(record.capa) : '';

  return {
    identificacion1: id1,
    identificacion2: id2 === id1 ? '' : id2,
    nombreAnimal,
    sexo,
    fechaNacimiento,
    capa,
  };
}
