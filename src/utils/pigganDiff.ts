import {
  AnimalType,
  PigganAnimalRecord,
  PigganDiffCategory,
  PigganDiffFieldChange,
  PigganDiffItem,
  PigganDiffSummary,
} from '../types/marisma';
import { normalizeDni, normalizeIdentifier, normalizeName } from './pigganComparison';
import { normalizePigganDate } from './pigganAutofill';

export interface PigganSpeciesDetectionResult {
  detected: AnimalType | null;
  equinoScore: number;
  bovinoScore: number;
  hasReadableText: boolean;
  reasons: string[];
}

/**
 * Analiza texto extraído de las primeras páginas de un PDF para detectar si corresponde
 * a un censo PIGGAN de EQUINO (listado SIGGAN/GTA) o BOVINO (DIBs).
 */
export function detectPigganPdfSpecies(pageTexts: string[]): PigganSpeciesDetectionResult {
  const combined = pageTexts.filter(Boolean).join('\n');
  const trimmed = combined.trim();

  if (trimmed.length < 40) {
    return {
      detected: null,
      equinoScore: 0,
      bovinoScore: 0,
      hasReadableText: false,
      reasons: [],
    };
  }

  let equinoScore = 0;
  let bovinoScore = 0;
  const equinoReasons: string[] = [];
  const bovinoReasons: string[] = [];

  // --- Señales de EQUINO ---
  if (/\bEQUINO\s*>/i.test(combined)) {
    equinoScore += 5;
    equinoReasons.push('Cabecera "EQUINO >"');
  }
  if (/T\.S\.\s*Equina/i.test(combined)) {
    equinoScore += 5;
    equinoReasons.push('Columna "T.S. Equina"');
  }
  if (/\bMorfotipo\b/i.test(combined)) {
    equinoScore += 3;
    equinoReasons.push('Campo "Morfotipo"');
  }
  if (/\bCABALLAR\b/i.test(combined)) {
    equinoScore += 3;
    equinoReasons.push('Especie "CABALLAR"');
  }
  if (/\bReseña\b/i.test(combined)) {
    equinoScore += 2;
    equinoReasons.push('Columna "Reseña"');
  }
  if (/^\d+\s*\|\s*[^|]*\|\s*\d{12,16}\b/m.test(combined)) {
    equinoScore += 4;
    equinoReasons.push('Filas tabulares con microchip numérico');
  }
  const chipMatches = combined.match(/\b(?:724|941|981|982|985|900)\d{12}\b/g) || [];
  if (chipMatches.length >= 2) {
    equinoScore += 3;
    equinoReasons.push(`${chipMatches.length} microchips numéricos detectados`);
  }

  // --- Señales de BOVINO ---
  if (/Ejemplar\s*\|?\s*[12]\s*\|?\s*para\s+archivo/i.test(combined)) {
    bovinoScore += 5;
    bovinoReasons.push('Formato DIB ("Ejemplar para archivo")');
  }
  if (/DOCUMENTO\s+DE\s+IDENTIFICACI[ÓO]N\s+BOVIN/i.test(combined)) {
    bovinoScore += 5;
    bovinoReasons.push('Documento de Identificación Bovino');
  }
  if (/Vacunado\s+de\s+lengua\s+azul/i.test(combined)) {
    bovinoScore += 5;
    bovinoReasons.push('Apartado "Vacunado de lengua azul"');
  }
  if (/NUMERO\s+DE\s+IDENTIFICACION/i.test(combined)) {
    bovinoScore += 4;
    bovinoReasons.push('Campo "NUMERO DE IDENTIFICACION"');
  }
  if (/PA[ÍI]SES\s+DE\s+ENGORDE/i.test(combined)) {
    bovinoScore += 4;
    bovinoReasons.push('Campo "PAÍSES DE ENGORDE"');
  }
  if (/EXPLOTACI[ÓO]N\s+DE\s+NACIMIENTO/i.test(combined)) {
    bovinoScore += 4;
    bovinoReasons.push('Campo "EXPLOTACIÓN DE NACIMIENTO"');
  }
  if (/BAJA\s+ANIMAL/i.test(combined)) {
    bovinoScore += 3;
    bovinoReasons.push('Sección "BAJA ANIMAL"');
  }
  if (/Fecha\s+de\s+expedici[óo]n/i.test(combined)) {
    bovinoScore += 2;
    bovinoReasons.push('Campo "Fecha de expedición"');
  }
  const crotalMatches = combined.match(/\bES\d{10,16}\b/g) || [];
  if (crotalMatches.length >= 1) {
    bovinoScore += crotalMatches.length >= 2 ? 6 : 4;
    bovinoReasons.push(
      crotalMatches.length === 1
        ? 'Crotal bovino (ES...) detectado'
        : `${crotalMatches.length} crotales bovinos (ES...) detectados`
    );
  }

  let detected: AnimalType | null = null;
  let reasons: string[] = [];

  if (bovinoScore >= 5 && bovinoScore >= equinoScore * 1.6) {
    detected = 'BOVINO';
    reasons = bovinoReasons.slice(0, 4);
  } else if (equinoScore >= 5 && equinoScore >= bovinoScore * 1.6) {
    detected = 'EQUINO';
    reasons = equinoReasons.slice(0, 4);
  }

  return {
    detected,
    equinoScore,
    bovinoScore,
    hasReadableText: true,
    reasons,
  };
}

/**
 * Respaldo tras la extracción (útil para PDFs escaneados o con formato nuevo):
 * verifica si la forma de los identificadores extraídos contradice la especie elegida.
 */
export function detectExtractedRecordsSpeciesMismatch(
  expected: AnimalType,
  records: PigganAnimalRecord[]
): string | null {
  const ids = records
    .map((r) => normalizeIdentifier(r.identificadorPrincipal))
    .filter(Boolean);
  if (ids.length === 0) return null;

  let crotalCount = 0;
  let chipCount = 0;
  for (const id of ids) {
    if (/^ES\d{10,16}$/i.test(id)) crotalCount++;
    else if (/^\d{12,16}$/.test(id)) chipCount++;
  }

  if (expected === 'EQUINO' && crotalCount / ids.length >= 0.7) {
    return `Posible especie equivocada: el ${Math.round(
      (crotalCount / ids.length) * 100
    )}% de los identificadores extraídos tienen formato de crotal bovino (ES...), aunque estás en la pestaña EQUINO.`;
  }
  if (expected === 'BOVINO' && chipCount / ids.length >= 0.7) {
    return `Posible especie equivocada: el ${Math.round(
      (chipCount / ids.length) * 100
    )}% de los identificadores extraídos tienen formato de microchip numérico, aunque estás en la pestaña BOVINO.`;
  }
  return null;
}

interface FieldDescriptor {
  field: keyof PigganAnimalRecord;
  label: string;
  mode: 'text' | 'id' | 'dni' | 'name' | 'date' | 'bool';
  isOwnerField?: boolean;
}

const COMPARED_FIELDS: FieldDescriptor[] = [
  { field: 'propietarioDniCif', label: 'DNI/CIF Titular', mode: 'dni', isOwnerField: true },
  { field: 'propietarioNombre', label: 'Titular', mode: 'name', isOwnerField: true },
  { field: 'identificadorSecundario', label: 'T.S. Equina / ID Sec.', mode: 'id' },
  { field: 'nombre', label: 'Nombre', mode: 'text' },
  { field: 'especieTexto', label: 'Especie', mode: 'text' },
  { field: 'morfotipo', label: 'Morfotipo', mode: 'text' },
  { field: 'sexo', label: 'Sexo', mode: 'text' },
  { field: 'fechaNacimiento', label: 'Fecha Nacimiento', mode: 'date' },
  { field: 'capa', label: 'Capa', mode: 'text' },
  { field: 'estadoActual', label: 'Estado', mode: 'text' },
  { field: 'origen', label: 'Origen', mode: 'text' },
  { field: 'explotacionNacimiento', label: 'Explotación Nac.', mode: 'id' },
  { field: 'fechaEntradaExplotacion', label: 'F. Entrada Explotación', mode: 'date' },
  { field: 'fechaIdentificacion', label: 'F. Identificación', mode: 'date' },
  { field: 'madre', label: 'Madre', mode: 'id' },
  { field: 'vacunadoLenguaAzul', label: 'Vacuna Lengua Azul', mode: 'bool' },
  { field: 'fechaVacunacionLenguaAzul', label: 'F. Vacuna Lengua Azul', mode: 'date' },
  { field: 'bajaAnimal', label: 'Baja Animal', mode: 'text' },
  { field: 'paisesEngorde', label: 'Países Engorde', mode: 'text' },
];

function normalizeFieldValue(val: unknown, mode: FieldDescriptor['mode']): string {
  if (mode === 'bool') return val ? 'SI' : 'NO';
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (mode === 'id') return normalizeIdentifier(s);
  if (mode === 'dni') return normalizeDni(s);
  if (mode === 'name') return normalizeName(s);
  if (mode === 'date') return normalizePigganDate(s);
  return s.toUpperCase().replace(/\s+/g, ' ');
}

function formatFieldValue(val: unknown, mode: FieldDescriptor['mode']): string {
  if (mode === 'bool') return val ? 'SÍ' : 'NO';
  const s = String(val ?? '').trim();
  return s || '—';
}

function getRecordFieldChanges(
  prev: PigganAnimalRecord,
  next: PigganAnimalRecord
): { changes: PigganDiffFieldChange[]; hasOwnerChange: boolean } {
  const changes: PigganDiffFieldChange[] = [];
  let hasOwnerChange = false;

  for (const desc of COMPARED_FIELDS) {
    const prevRaw = prev[desc.field];
    const nextRaw = next[desc.field];
    const prevNorm = normalizeFieldValue(prevRaw, desc.mode);
    const nextNorm = normalizeFieldValue(nextRaw, desc.mode);

    if (prevNorm === nextNorm) continue;

    if (desc.isOwnerField) hasOwnerChange = true;
    changes.push({
      field: desc.field,
      label: desc.label,
      before: formatFieldValue(prevRaw, desc.mode),
      after: formatFieldValue(nextRaw, desc.mode),
    });
  }

  return { changes, hasOwnerChange };
}

function toDiffItem(
  category: PigganDiffCategory,
  rec: PigganAnimalRecord,
  changes: PigganDiffFieldChange[]
): PigganDiffItem {
  return {
    category,
    identificadorPrincipal: rec.identificadorPrincipal || '',
    identificadorSecundario: rec.identificadorSecundario || undefined,
    nombre: rec.nombre || undefined,
    sexo: rec.sexo || undefined,
    fechaNacimiento: rec.fechaNacimiento || undefined,
    propietarioNombre: rec.propietarioNombre || undefined,
    propietarioDniCif: rec.propietarioDniCif || undefined,
    estadoActual: rec.estadoActual || undefined,
    changes,
  };
}

/**
 * Compara todos los campos entre el último PDF PIGGAN guardado y el nuevo PDF analizado.
 */
export function computePigganDiff(params: {
  especie: AnimalType;
  previousAnimals: PigganAnimalRecord[];
  nextAnimals: PigganAnimalRecord[];
  archivoAnterior?: string;
  fechaDocumentoAnterior?: string;
  archivoNuevo?: string;
  fechaDocumentoNuevo?: string;
}): PigganDiffSummary {
  const {
    especie,
    previousAnimals,
    nextAnimals,
    archivoAnterior,
    fechaDocumentoAnterior,
    archivoNuevo,
    fechaDocumentoNuevo,
  } = params;

  const esPrimeraCarga = previousAnimals.length === 0;

  // Indexar registros anteriores por identificador principal y secundario (en equino)
  const prevById1 = new Map<string, number[]>();
  const prevById2 = new Map<string, number[]>();
  previousAnimals.forEach((rec, idx) => {
    const id1 = normalizeIdentifier(rec.identificadorPrincipal);
    const id2 = normalizeIdentifier(rec.identificadorSecundario);
    if (id1) {
      const list = prevById1.get(id1) || [];
      list.push(idx);
      prevById1.set(id1, list);
    }
    if (id2) {
      const list = prevById2.get(id2) || [];
      list.push(idx);
      prevById2.set(id2, list);
    }
  });

  const matchedPrevIndices = new Set<number>();
  const items: PigganDiffItem[] = [];
  let altas = 0;
  let bajas = 0;
  let cambiosTitular = 0;
  let otrosCambios = 0;
  let sinCambios = 0;

  if (esPrimeraCarga) {
    altas = nextAnimals.length;
    return {
      especie,
      fechaComparacion: new Date().toISOString(),
      archivoAnterior,
      fechaDocumentoAnterior,
      archivoNuevo,
      fechaDocumentoNuevo,
      esPrimeraCarga: true,
      totalAnterior: 0,
      totalNuevo: nextAnimals.length,
      counts: {
        altas,
        bajas: 0,
        cambiosTitular: 0,
        otrosCambios: 0,
        sinCambios: 0,
      },
      items: [],
    };
  }

  for (const nextRec of nextAnimals) {
    const id1 = normalizeIdentifier(nextRec.identificadorPrincipal);
    const id2 = normalizeIdentifier(nextRec.identificadorSecundario);

    let matchedIdx: number | undefined;
    if (id1 && prevById1.has(id1)) {
      matchedIdx = prevById1.get(id1)!.find((i) => !matchedPrevIndices.has(i));
    }
    if (matchedIdx === undefined && especie === 'EQUINO' && id2 && prevById2.has(id2)) {
      matchedIdx = prevById2.get(id2)!.find((i) => !matchedPrevIndices.has(i));
    }

    if (matchedIdx === undefined) {
      altas++;
      items.push(toDiffItem('ALTA', nextRec, []));
      continue;
    }

    matchedPrevIndices.add(matchedIdx);
    const prevRec = previousAnimals[matchedIdx];
    const { changes, hasOwnerChange } = getRecordFieldChanges(prevRec, nextRec);

    if (changes.length === 0) {
      sinCambios++;
    } else if (hasOwnerChange) {
      cambiosTitular++;
      items.push(toDiffItem('CAMBIO_TITULAR', nextRec, changes));
    } else {
      otrosCambios++;
      items.push(toDiffItem('OTRO_CAMBIO', nextRec, changes));
    }
  }

  previousAnimals.forEach((prevRec, idx) => {
    if (matchedPrevIndices.has(idx)) return;
    bajas++;
    items.push(toDiffItem('BAJA', prevRec, []));
  });

  const order: Record<PigganDiffCategory, number> = {
    CAMBIO_TITULAR: 0,
    ALTA: 1,
    BAJA: 2,
    OTRO_CAMBIO: 3,
  };
  items.sort((a, b) => {
    const diff = order[a.category] - order[b.category];
    if (diff !== 0) return diff;
    return (a.identificadorPrincipal || '').localeCompare(b.identificadorPrincipal || '');
  });

  return {
    especie,
    fechaComparacion: new Date().toISOString(),
    archivoAnterior,
    fechaDocumentoAnterior,
    archivoNuevo,
    fechaDocumentoNuevo,
    esPrimeraCarga: false,
    totalAnterior: previousAnimals.length,
    totalNuevo: nextAnimals.length,
    counts: {
      altas,
      bajas,
      cambiosTitular,
      otrosCambios,
      sinCambios,
    },
    items,
  };
}

/**
 * Recorta la lista de elementos persistida dentro de `piggan_imports.resumen_json`
 * para mantener rápida y ligera la base de datos si una carga trae cientos de cambios.
 */
export function compactPigganDiffForStorage(
  diff: PigganDiffSummary,
  maxItems = 500
): PigganDiffSummary {
  if (diff.items.length <= maxItems) {
    return { ...diff, truncated: false };
  }
  return {
    ...diff,
    truncated: true,
    items: diff.items.slice(0, maxItems),
  };
}
