import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { EntradaRemesa, EntradaPersona } from '../../src/types/marisma.js';
import { PLANTILLA_ENTRADAS_XLSX_BASE64 } from '../templates/embeddedTemplates.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TEMPLATE_FILENAME = 'MODELO SOLICITUD PERMISOS ENTRADA GANADEROS AYTO HINOJOS 26-27.xlsx';
const MIN_ROWS_PER_DAY = 7;

export function buildEntradaXlsxFilename(campana?: string): string {
  const shortCamp = (campana || '2026-2027')
    .trim()
    .replace(/\b20(\d{2})\b/g, '$1')
    .replace(/[\\/:*?"<>|]/g, '-');
  return `SOLICITUD PERMISOS ENTRADA GANADEROS AYTO HINOJOS ${shortCamp}.xlsx`;
}

function getTemplateBuffer(): Buffer {
  const candidatePaths = [
    path.resolve(__dirname, `../templates/${TEMPLATE_FILENAME}`),
    path.resolve(process.cwd(), `server/templates/${TEMPLATE_FILENAME}`),
    path.resolve(process.cwd(), `templates/${TEMPLATE_FILENAME}`),
  ];
  for (const p of candidatePaths) {
    if (fs.existsSync(p)) {
      return fs.readFileSync(p);
    }
  }
  return Buffer.from(PLANTILLA_ENTRADAS_XLSX_BASE64, 'base64');
}

function escapeXml(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildInlineCell(ref: string, styleId: number, value: string): string {
  if (!value) {
    return `<c r="${ref}" s="${styleId}"/>`;
  }
  return `<c r="${ref}" s="${styleId}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

const WEEKDAY_NAMES_UPPER = [
  'DOMINGO',
  'LUNES',
  'MARTES',
  'MIÉRCOLES',
  'JUEVES',
  'VIERNES',
  'SÁBADO',
];

function getDiaSemanaFromDate(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return WEEKDAY_NAMES_UPPER[dt.getUTCDay()] || '';
}

export function formatFaenaXlsx(persona: EntradaPersona): string {
  if (!persona.esTitular) {
    return 'ACOMPAÑANDO';
  }
  const baseFaena = (persona.faena || 'REPASAR').trim().toUpperCase();
  const count = persona.animales?.length || 0;
  if ((baseFaena === 'RECOGER' || baseFaena === 'SOLTAR') && count > 0) {
    return `${baseFaena} ${count}`;
  }
  return baseFaena;
}

export function formatPlazasXlsx(persona: EntradaPersona): string {
  if (!persona.esTitular || !persona.animales || persona.animales.length === 0) {
    return '';
  }
  return persona.animales
    .map((a) => (a.plazaNumero || '').trim().toUpperCase())
    .filter(Boolean)
    .join(' ');
}

export function formatChipsXlsx(persona: EntradaPersona): string {
  if (!persona.esTitular || !persona.animales || persona.animales.length === 0) {
    return '';
  }
  return persona.animales
    .map((a) => (a.identificacionChip || '').trim())
    .filter(Boolean)
    .join(' ');
}

export function formatObservacionesXlsx(persona: EntradaPersona): string {
  if (!persona.esTitular) {
    return '';
  }
  const rawMat = (persona.matriculas || '').trim().toUpperCase();
  const matriculaFormatted = rawMat
    ? rawMat.startsWith('MATRICULA')
      ? rawMat
      : `MATRICULAS: ${rawMat}`
    : '';
  const obsRaw = (persona.observacionesRaw || '').trim().toUpperCase();
  return [matriculaFormatted, obsRaw].filter(Boolean).join(' · ');
}

/**
 * Genera el archivo .XLSX oficial replicando exactamente la estética de la plantilla oficial 26-27.
 */
export async function generateEntradaXlsx(
  remesa: EntradaRemesa,
  ownerDniById?: Record<string, string>
): Promise<Buffer> {
  const templateBuffer = getTemplateBuffer();
  const zip = await JSZip.loadAsync(templateBuffer);

  const sheetFile = zip.file('xl/worksheets/sheet1.xml');
  if (!sheetFile) {
    throw new Error('No se encontró xl/worksheets/sheet1.xml en la plantilla XLSX');
  }

  let sheetXml = await sheetFile.async('string');

  // Extraer filas 1 a 6 exactas de la plantilla (encabezados y estilos originales)
  const sheetDataStart = sheetXml.indexOf('<sheetData>');
  const sheetDataEnd = sheetXml.indexOf('</sheetData>');
  if (sheetDataStart === -1 || sheetDataEnd === -1) {
    throw new Error('Estructura XML inválida en sheet1.xml');
  }

  const rawSheetData = sheetXml.slice(sheetDataStart + '<sheetData>'.length, sheetDataEnd);
  const rowMatches = [...rawSheetData.matchAll(/<row\b[^>]*>.*?<\/row>/gs)].map((m) => m[0]);
  if (rowMatches.length < 6) {
    throw new Error('La plantilla XLSX no contiene las 6 filas de cabecera esperadas');
  }

  // Filas 1..6 originales
  const headerRows = rowMatches.slice(0, 6);

  // Actualizar título oficial en D4 (fila 4) preservando el estilo s="10"
  const tituloOficial = (
    remesa.tituloOficial || 'PERMISOS DE ENTRADA DE GANADEROS A LA MARISMA DE HINOJOS'
  )
    .trim()
    .toUpperCase();

  headerRows[3] = headerRows[3].replace(
    /<c r="D4" s="10"[^>]*>(?:<v>.*?<\/v>)?<\/c>/,
    buildInlineCell('D4', 10, tituloOficial)
  );

  // Ordenar personas dentro de cada día: cada Titular seguido inmediatamente de sus propios Acompañantes
  const orderDayPersonasHierarchically = (dayList: EntradaPersona[]): EntradaPersona[] => {
    const sorted = [...dayList].sort((a, b) => (a.ordenFila ?? 0) - (b.ordenFila ?? 0));
    const result: EntradaPersona[] = [];
    const usedIds = new Set<string>();

    for (const titular of sorted.filter((p) => p.esTitular)) {
      result.push(titular);
      usedIds.add(titular.id);
      for (const acomp of sorted.filter((p) => !p.esTitular && p.titularId === titular.id)) {
        result.push(acomp);
        usedIds.add(acomp.id);
      }
    }
    for (const leftover of sorted) {
      if (!usedIds.has(leftover.id)) {
        result.push(leftover);
      }
    }
    return result;
  };

  // Agrupar personas por día de la remesa respetando el orden de fechas seleccionadas
  const personas = [...(remesa.personas || [])].sort(
    (a, b) => (a.ordenFila ?? 0) - (b.ordenFila ?? 0)
  );

  const orderedDayKeys: Array<{ key: string; diaLabel: string; personas: EntradaPersona[] }> = [];
  const fechas = Array.isArray(remesa.fechas) ? [...remesa.fechas].sort() : [];

  for (const f of fechas) {
    const matched = orderDayPersonasHierarchically(personas.filter((p) => p.fecha === f));
    const diaFromPersona = matched.find((p) => p.diaSemana)?.diaSemana;
    const diaLabel = (diaFromPersona || getDiaSemanaFromDate(f) || f).trim().toUpperCase();
    orderedDayKeys.push({ key: f, diaLabel, personas: matched });
  }

  // Incluir cualquier persona cuya fecha no estuviera en remesa.fechas
  for (const p of personas) {
    const key = p.fecha || p.diaSemana || 'GENERAL';
    const existing = orderedDayKeys.find((g) => g.key === key);
    if (existing) {
      if (!existing.personas.some((ep) => ep.id === p.id)) {
        existing.personas.push(p);
      }
    } else {
      orderedDayKeys.push({
        key,
        diaLabel: (p.diaSemana || getDiaSemanaFromDate(key) || key).trim().toUpperCase(),
        personas: [p],
      });
    }
  }
  orderedDayKeys.forEach((g) => {
    g.personas = orderDayPersonasHierarchically(g.personas);
  });

  // Generar filas a partir de la fila 7 (mínimo 7 huecos por cada día de la tanda)
  const dataRowsXml: string[] = [];
  let currentRowNum = 7;

  orderedDayKeys.forEach((dayGroup, dayIdx) => {
    const slotsCount = Math.max(MIN_ROWS_PER_DAY, dayGroup.personas.length);

    for (let i = 0; i < slotsCount; i++) {
      const persona = dayGroup.personas[i];
      // La primera fila a partir del segundo día usa los estilos con borde superior fino (26..31)
      const isDayDividerRow = dayIdx > 0 && i === 0;

      const sDia = isDayDividerRow ? 26 : 19;
      const sDni = isDayDividerRow ? 26 : 19;
      const sNombre = isDayDividerRow ? 27 : 20;
      const sFaena = isDayDividerRow ? 28 : 21;
      const sPlaza = isDayDividerRow ? 28 : 21;
      const sChip = isDayDividerRow ? 30 : 24;
      const sFinca = isDayDividerRow ? 27 : 20;
      const sObs = isDayDividerRow ? 31 : 25;

      const diaVal = dayGroup.diaLabel;
      const dniVal = persona
        ? (persona.dni || (persona.ownerId && ownerDniById?.[persona.ownerId]) || '')
            .trim()
            .toUpperCase()
        : '';
      const nombreVal = persona ? (persona.nombreApellidos || '').trim().toUpperCase() : '';
      const faenaVal = persona ? formatFaenaXlsx(persona) : '';
      const plazaVal = persona ? formatPlazasXlsx(persona) : '';
      const chipVal = persona ? formatChipsXlsx(persona) : '';
      const fincaVal = 'MARISMA DE HINOJOS';
      const obsVal = persona ? formatObservacionesXlsx(persona) : '';

      // Ajustar alto de fila cuando hay múltiples microchips, plazas o texto largo
      const approxChipLines = chipVal ? Math.max(1, Math.ceil(chipVal.length / 20)) : 1;
      const approxPlazaLines = plazaVal ? Math.max(1, Math.ceil(plazaVal.length / 10)) : 1;
      const approxNameLines = nombreVal ? Math.max(1, Math.ceil(nombreVal.length / 36)) : 1;
      const approxObsLines = obsVal ? Math.max(1, Math.ceil(obsVal.length / 55)) : 1;
      const maxLines = Math.max(approxChipLines, approxPlazaLines, approxNameLines, approxObsLines);
      const rowHeight = maxLines > 1 ? Math.max(18 * maxLines, 26) : 15;
      const customHeightAttr = maxLines > 1 ? 'true' : 'false';

      const cellsXml = [
        buildInlineCell(`B${currentRowNum}`, sDia, diaVal),
        buildInlineCell(`C${currentRowNum}`, sDni, dniVal),
        buildInlineCell(`D${currentRowNum}`, sNombre, nombreVal),
        buildInlineCell(`E${currentRowNum}`, sFaena, faenaVal),
        buildInlineCell(`F${currentRowNum}`, sPlaza, plazaVal),
        buildInlineCell(`G${currentRowNum}`, sChip, chipVal),
        buildInlineCell(`H${currentRowNum}`, sFinca, fincaVal),
        buildInlineCell(`I${currentRowNum}`, sObs, obsVal),
      ].join('');

      dataRowsXml.push(
        `<row r="${currentRowNum}" customFormat="false" ht="${rowHeight}" hidden="false" customHeight="${customHeightAttr}" outlineLevel="0" collapsed="false">${cellsXml}</row>`
      );
      currentRowNum++;
    }
  });

  const lastRow = Math.max(6, currentRowNum - 1);

  // Reemplazar sheetData completo
  sheetXml =
    sheetXml.slice(0, sheetDataStart + '<sheetData>'.length) +
    headerRows.join('') +
    dataRowsXml.join('') +
    sheetXml.slice(sheetDataEnd);

  // Actualizar dimension al rango real de la tabla
  sheetXml = sheetXml.replace(
    /<dimension ref="[^"]*"\/>/,
    `<dimension ref="B1:I${lastRow}"/>`
  );

  // Mantener únicamente las celdas combinadas del encabezado (D2:H2 y D4:H4), quitando B21:I21 de la muestra
  sheetXml = sheetXml.replace(
    /<mergeCells count="[^"]*">.*?<\/mergeCells>/s,
    '<mergeCells count="2"><mergeCell ref="D2:H2"/><mergeCell ref="D4:H4"/></mergeCells>'
  );

  zip.file('xl/worksheets/sheet1.xml', sheetXml);

  // Centrar la columna OBSERVACIONES (estilos cellXfs índice 25 y 31 en styles.xml)
  const stylesFile = zip.file('xl/styles.xml');
  if (stylesFile) {
    let stylesXml = await stylesFile.async('string');
    const cellXfsMatch = stylesXml.match(/(<cellXfs[^>]*>)(.*?)(<\/cellXfs>)/s);
    if (cellXfsMatch) {
      const xfMatches = [...cellXfsMatch[2].matchAll(/<xf\b[^>]*>(?:.*?<\/xf>)?/gs)].map((m) => m[0]);
      for (const idx of [25, 31]) {
        if (xfMatches[idx]) {
          xfMatches[idx] = xfMatches[idx]
            .replace('horizontal="left"', 'horizontal="center"')
            .replace('wrapText="false"', 'wrapText="true"');
        }
      }
      stylesXml = stylesXml.replace(
        cellXfsMatch[0],
        `${cellXfsMatch[1]}${xfMatches.join('')}${cellXfsMatch[3]}`
      );
      zip.file('xl/styles.xml', stylesXml);
    }
  }

  return await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
