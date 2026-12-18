import { AnimalType, PigganAnimalRecord } from '../types/marisma';
import type { ParsedPage } from './pigganPdfExtractor';
import { normalizeDni, normalizeIdentifier } from './pigganComparison';

export interface LocalParseResult {
  records: PigganAnimalRecord[];
  matchedPagesCount: number;
  expectedTotalCount: number | null;
  unmatchedPages: ParsedPage[];
  sampleBatchPage: ParsedPage | null;
  sampleExpectedCount: number;
  fechaDocumento?: string;
  explotacionCodigo?: string;
  coverageRatio: number;
}

/**
 * Recorta el "Ejemplar 2 para archivo del ganadero" y códigos de barras duplicados
 * en DIBs de bovino para reducir >50% los tokens antes de enviar a IA o parsear.
 */
export function stripBovinoSecondCopy(text: string): string {
  const clean = (text || '').trim();
  if (!clean) return '';
  const splitIdx = clean.search(/Ejemplar\s*\|\s*2\s*\|\s*para archivo|Ejemplar\s+2\s+para archivo/i);
  const firstHalf = splitIdx > 0 ? clean.slice(0, splitIdx) : clean;
  return firstHalf
    .split('\n')
    .filter((line) => {
      const l = line.trim();
      if (!l) return false;
      if (l.startsWith('‡') && l.endsWith('Š')) return false;
      if (l === 'COPIA DEL ORIGINAL' || l === 'FIRMA DEL PRODUCTOR') return false;
      return true;
    })
    .join('\n');
}

/**
 * Limpia líneas de navegación/ruido web repetidas en listados PDF de PIGGAN Equino.
 */
export function cleanEquinoTextForAi(text: string): string {
  return (text || '')
    .split('\n')
    .map((l) => l.replace(/\s*\|\s*Reseña\s*\|\s*/g, ' | ').replace(/\s*\|\s*Pinche\s*\|\s*para\s*\|\s*/g, ' | '))
    .filter((line) => {
      const t = line.trim();
      if (!t) return false;
      if (/^MODIFICACIÓN DE DATOS DEL TITULAR/i.test(t)) return false;
      if (/^Información recogida en/i.test(t)) return false;
      if (/<<<-.*->>>/.test(t) && !/^\d+\s*\|/.test(t)) return false;
      return true;
    })
    .join('\n');
}

function normalizeSexText(raw: string): 'H' | 'M' | '' {
  const v = (raw || '').trim().toUpperCase();
  if (v === 'H' || v.startsWith('HEMB')) return 'H';
  if (v === 'M' || v.startsWith('MACH')) return 'M';
  return '';
}

/**
 * Parser estructural local para listados tabulares de PIGGAN Equino (SIGGAN / GTA).
 */
export function parseEquinoPagesLocally(pages: ParsedPage[]): LocalParseResult {
  const records: PigganAnimalRecord[] = [];
  const unmatchedPages: ParsedPage[] = [];
  let matchedPagesCount = 0;
  let expectedTotalCount: number | null = null;
  let fechaDocumento: string | undefined;
  let explotacionCodigo: string | undefined;

  let firstSamplePage: ParsedPage | null = null;
  let firstSampleExpected = 0;

  for (const page of pages) {
    const rawText = page.text || '';
    if (!rawText.trim() || page.imageBase64) {
      unmatchedPages.push(page);
      continue;
    }

    const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);

    if (expectedTotalCount === null) {
      const regMatch = rawText.match(/Registros\s*:\s*(\d+)/i);
      if (regMatch) expectedTotalCount = parseInt(regMatch[1], 10);
    }

    const pageRecords: PigganAnimalRecord[] = [];
    const sampleLines: string[] = [];

    for (const line of lines) {
      if (
        /^EQUINO\s*>/i.test(line) ||
        /T\.S\.Equina\s*\|/i.test(line) ||
        /^Registros\s*:/i.test(line)
      ) {
        sampleLines.push(line);
        continue;
      }

      const parts = line.split(' | ').map((s) => s.trim());
      // Formato estándar SIGGAN Equino: 17 celdas empezando por nº fila entero
      if (/^\d+$/.test(parts[0]) && parts.length === 17) {
        const tsEquina = normalizeIdentifier(parts[1] === '-' ? '' : parts[1]);
        const chip = normalizeIdentifier(parts[2] === '-' ? '' : parts[2]);
        const nombre = parts[3] === '-' ? '' : parts[3];
        const especieTexto = parts[4] || 'CABALLAR';
        const morfotipo = parts[5] === '-' ? '' : parts[5];
        const sexo = normalizeSexText(parts[6]);
        const estadoActual = (parts[7] || '').toUpperCase();
        const origen = parts[8] || '';
        const fechaEntradaExplotacion = parts[9] === '-' ? '' : parts[9];
        const fechaNacimiento = parts[10] === '-' ? '' : parts[10];
        const fechaIdentificacion = parts[11] === '-' ? '' : parts[11];
        const madre = normalizeIdentifier(parts[12] === '-' ? '' : parts[12]);
        const capa = parts[13] === '-' ? '' : parts[13];
        // parts[14] === 'Reseña'
        const dni = normalizeDni(parts[15] === '-' ? '' : parts[15]);
        const prop = (parts[16] || '').trim();

        if (!explotacionCodigo && /^\d{3}\s+[A-Z]\d+$/i.test(origen)) {
          explotacionCodigo = origen;
        }

        const alertas: string[] = [];
        if (!chip && !tsEquina) alertas.push('Sin identificador principal ni secundario legible');
        if (!dni) alertas.push('Sin DNI/CIF de propietario');

        if (sampleLines.length < 8) {
          sampleLines.push(line);
        }

        pageRecords.push({
          id: `pg_equino_p${page.pageNumber}_r${parts[0]}_${Date.now().toString(36)}`,
          especie: 'EQUINO',
          numeroFila: parseInt(parts[0], 10) || pageRecords.length + 1,
          paginaPdf: page.pageNumber,
          identificadorPrincipal: chip,
          identificadorSecundario: tsEquina,
          nombre,
          especieTexto,
          morfotipo,
          sexo,
          fechaNacimiento,
          capa,
          estadoActual,
          origen,
          explotacionNacimiento: '',
          fechaEntradaExplotacion,
          fechaIdentificacion,
          madre,
          propietarioDniCif: dni,
          propietarioNombre: prop,
          alertas,
        });
      }
    }

    if (pageRecords.length > 0) {
      matchedPagesCount++;
      records.push(...pageRecords);
      if (!firstSamplePage) {
        firstSamplePage = {
          pageNumber: page.pageNumber,
          text: cleanEquinoTextForAi(sampleLines.join('\n')),
        };
        firstSampleExpected = pageRecords.slice(0, 5).length;
      }
    } else {
      unmatchedPages.push(page);
    }
  }

  const coverageRatio =
    expectedTotalCount && expectedTotalCount > 0
      ? records.length / expectedTotalCount
      : pages.length > 0
        ? matchedPagesCount / pages.length
        : 0;

  return {
    records,
    matchedPagesCount,
    expectedTotalCount,
    unmatchedPages,
    sampleBatchPage: firstSamplePage,
    sampleExpectedCount: firstSampleExpected,
    fechaDocumento,
    explotacionCodigo,
    coverageRatio,
  };
}

/**
 * Parser estructural local para DIBs de Bovino (1 DIB por página).
 */
export function parseBovinoPagesLocally(pages: ParsedPage[]): LocalParseResult {
  const records: PigganAnimalRecord[] = [];
  const unmatchedPages: ParsedPage[] = [];
  let matchedPagesCount = 0;
  let fechaDocumento: string | undefined;
  let explotacionCodigo: string | undefined;
  let firstSamplePage: ParsedPage | null = null;

  for (const page of pages) {
    const rawText = page.text || '';
    if (!rawText.trim() || page.imageBase64) {
      unmatchedPages.push(page);
      continue;
    }

    const ej1 = stripBovinoSecondCopy(rawText);

    const fechaExp = ej1.match(/Fecha de expedición:\s*\|\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1]?.trim() || '';
    if (!fechaDocumento && fechaExp) fechaDocumento = fechaExp;

    // Crotal: preferir la línea limpia debajo del código de barras
    const crotalMatch =
      ej1.match(/NUMERO DE IDENTIFICACION[\s\S]{0,120}?\n(ES\d{10,16})\b/i) ||
      ej1.match(/\b(ES\d{10,16})\b/);
    const crotal = normalizeIdentifier(crotalMatch?.[1]);

    const nacMatch = ej1.match(/Fecha de Nacimiento\s*\|\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1]?.trim() || '';
    const rawSex = ej1.match(/Sexo\s*\|\s*(HEMBRA|MACHO)/i)?.[1] || '';
    const sexo = normalizeSexText(rawSex);
    const paisEngorde = ej1.match(/PAÍSES DE ENGORDE:\s*\|\s*([^\n|]+)/i)?.[1]?.trim() || '';
    const madre = normalizeIdentifier(ej1.match(/Código de la Madre\s*\|\s*([A-Z0-9]+)/i)?.[1]);
    const expNac = normalizeIdentifier(ej1.match(/EXPLOTACIÓN DE NACIMIENTO\s*\|\s*([A-Z0-9]+)/i)?.[1]);

    const incMatch = ej1.match(/([0-9]{3}\s+[A-Z]\d+)\s*\|\s*‡?(ES\d{10,16})[a-zA-Z]?Š?\s*\|\s*(\d{2}\/\d{2}\/\d{4})/);
    const fechaIncorp =
      incMatch?.[3]?.trim() ||
      ej1.match(/FECHA DE INCORPORACION A LA EXPLOTACION[\s\S]{0,120}?(\d{2}\/\d{2}\/\d{4})/i)?.[1]?.trim() ||
      '';

    if (!explotacionCodigo) {
      const regaMatch = ej1.match(/\b(ES\d{12})\s*\|\s*DNI\/CIF/i);
      if (regaMatch) explotacionCodigo = regaMatch[1];
      else if (incMatch?.[1]) explotacionCodigo = incMatch[1];
    }

    const titular = ej1.match(/TITULAR\s*\|\s*([^\n]+)/i)?.[1]?.replace(/\s*\|\s*/g, ' ').trim() || '';
    const dni = normalizeDni(ej1.match(/DNI\/CIF\s*\|\s*([A-Z0-9-]+)/i)?.[1]);

    const vacMatch = ej1.match(/Vacunado de lengua azul:[\s\S]{0,140}?Fecha:\s*\|\s*(\d{2}\/\d{2}\/\d{2,4})/i);
    const hasVacMent = /Vacunado de lengua azul/i.test(ej1);
    const fechaVac = vacMatch?.[1]?.trim() || '';
    const vacunadoLenguaAzul = Boolean(fechaVac) || (hasVacMent && /Fecha:\s*\|\s*\d/i.test(ej1));

    // Comprobar si hay texto relleno junto a BAJA ANIMAL (ej. fecha en Día/Mes/Año o destino salida)
    let bajaAnimal = '';
    const bajaLine = ej1.match(/ANIMAL\s*\|\s*Día\s*\|\s*Mes\s*\|\s*Año([^\n]*)/i)?.[1]?.trim();
    if (bajaLine && /\d/.test(bajaLine)) {
      bajaAnimal = bajaLine;
    }

    if (!crotal || !dni) {
      unmatchedPages.push(page);
      continue;
    }

    matchedPagesCount++;
    if (!firstSamplePage) {
      firstSamplePage = {
        pageNumber: page.pageNumber,
        text: ej1,
      };
    }

    const alertas: string[] = [];
    if (!nacMatch) alertas.push('Sin fecha de nacimiento');
    if (!titular) alertas.push('Sin nombre de titular');

    records.push({
      id: `pg_bovino_p${page.pageNumber}_${crotal}_${Date.now().toString(36)}`,
      especie: 'BOVINO',
      numeroFila: page.pageNumber,
      paginaPdf: page.pageNumber,
      identificadorPrincipal: crotal,
      identificadorSecundario: '',
      nombre: '',
      especieTexto: 'BOVINO',
      morfotipo: '',
      sexo,
      fechaNacimiento: nacMatch,
      capa: '',
      estadoActual: bajaAnimal ? 'BAJA' : 'ALTA',
      origen: paisEngorde,
      explotacionNacimiento: expNac,
      fechaEntradaExplotacion: fechaIncorp,
      fechaIdentificacion: '',
      madre,
      propietarioDniCif: dni,
      propietarioNombre: titular,
      vacunadoLenguaAzul,
      fechaVacunacionLenguaAzul: fechaVac,
      bajaAnimal,
      paisesEngorde: paisEngorde,
      fechaExpedicionDib: fechaExp,
      alertas,
    });
  }

  const coverageRatio = pages.length > 0 ? matchedPagesCount / pages.length : 0;

  return {
    records,
    matchedPagesCount,
    expectedTotalCount: pages.length,
    unmatchedPages,
    sampleBatchPage: firstSamplePage,
    sampleExpectedCount: 1,
    fechaDocumento,
    explotacionCodigo,
    coverageRatio,
  };
}

/**
 * Compara la muestra extraída por la IA contra los primeros registros extraídos localmente
 * para detectar si PIGGAN cambió el orden de columnas o etiquetas en una futura versión del PDF.
 */
export function verifyLocalSampleMatchesAi(
  especie: AnimalType,
  localRecords: PigganAnimalRecord[],
  aiSampleRecords: PigganAnimalRecord[]
): boolean {
  if (localRecords.length === 0 || aiSampleRecords.length === 0) return false;

  const sampleIds = new Set(
    aiSampleRecords
      .map((a) => normalizeIdentifier(a.identificadorPrincipal) || normalizeIdentifier(a.identificadorSecundario))
      .filter(Boolean)
  );
  if (sampleIds.size === 0) return false;

  let matches = 0;
  for (const aiRec of aiSampleRecords) {
    const aiId1 = normalizeIdentifier(aiRec.identificadorPrincipal);
    const aiId2 = normalizeIdentifier(aiRec.identificadorSecundario);
    const aiDni = normalizeDni(aiRec.propietarioDniCif);

    const foundLocal = localRecords.find(
      (loc) =>
        (aiId1 && normalizeIdentifier(loc.identificadorPrincipal) === aiId1) ||
        (aiId2 && normalizeIdentifier(loc.identificadorSecundario) === aiId2)
    );

    if (foundLocal) {
      const sameDni = !aiDni || !foundLocal.propietarioDniCif || normalizeDni(foundLocal.propietarioDniCif) === aiDni;
      const sameSex = !aiRec.sexo || !foundLocal.sexo || aiRec.sexo === foundLocal.sexo;
      if (sameDni && sameSex) {
        matches++;
      }
    }
  }

  const ratio = matches / aiSampleRecords.length;
  return especie === 'BOVINO' ? matches >= 1 : ratio >= 0.7;
}
