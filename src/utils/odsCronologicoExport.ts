import JSZip from 'jszip';
import { Movement, Animal } from '../types/marisma';

function escapeXml(str: any): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Formatea estrictamente cualquier formato de fecha a DD/MM/YYYY
 */
export function formatDateDDMMYYYY(val?: string | null): string {
  if (!val || typeof val !== 'string' || !val.trim()) return '-';
  let str = val.trim();
  str = str.replace(/^(entra\s*|entrada\s*|rev\s*|revisión\s*|revision\s*|liberada\s*|salida\s*)/i, '').trim();
  if (!str) return '-';

  // YYYY-MM-DD (ej: 2026-05-18)
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const year = isoMatch[1];
    const month = isoMatch[2].padStart(2, '0');
    const day = isoMatch[3].padStart(2, '0');
    return `${day}/${month}/${year}`;
  }

  // DD/MM/YYYY
  const dmy4Match = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmy4Match) {
    const day = dmy4Match[1].padStart(2, '0');
    const month = dmy4Match[2].padStart(2, '0');
    const year = dmy4Match[3];
    return `${day}/${month}/${year}`;
  }

  // DD/MM/YY
  const dmy2Match = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2})$/);
  if (dmy2Match) {
    const day = dmy2Match[1].padStart(2, '0');
    const month = dmy2Match[2].padStart(2, '0');
    const year = Number(dmy2Match[3]) > 50 ? `19${dmy2Match[3]}` : `20${dmy2Match[3]}`;
    return `${day}/${month}/${year}`;
  }

  // Date object
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    const day = String(parsed.getDate()).padStart(2, '0');
    const month = String(parsed.getMonth() + 1).padStart(2, '0');
    const year = String(parsed.getFullYear());
    return `${day}/${month}/${year}`;
  }

  return str;
}

export async function exportMovimientosODS(movements: Movement[], animals: Animal[]): Promise<void> {
  const zip = new JSZip();

  // 1. mimetype (sin compresión obligatoria por especificación ODF)
  zip.file('mimetype', 'application/vnd.oasis.opendocument.spreadsheet', { compression: 'STORE' });

  // 2. META-INF/manifest.xml
  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;
  zip.file('META-INF/manifest.xml', manifestXml);

  // 3. styles.xml
  const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
  office:version="1.2">
  <office:styles>
    <style:default-style style:family="table-cell">
      <style:text-properties fo:font-size="10pt" style:font-name="Arial"/>
    </style:default-style>
  </office:styles>
</office:document-styles>`;
  zip.file('styles.xml', stylesXml);

  // 4. content.xml con diseño institucional centrado y con colores semánticos
  const now = new Date();
  const exportDate = formatDateDDMMYYYY(now.toISOString().slice(0, 10));

  // Mapa rápido de animales para asociar datos
  const animalMap = new Map<string, Animal>();
  for (const an of animals) {
    animalMap.set(an.id, an);
  }

  let rowsXml = '';

  for (let i = 0; i < movements.length; i++) {
    const m = movements[i];
    const an = animalMap.get(m.animalId) || animals.find(
      (a) =>
        a.nombreAnimal?.trim().toLowerCase() === m.nombreAnimal?.trim().toLowerCase() &&
        a.propietario?.trim().toLowerCase() === m.propietario?.trim().toLowerCase()
    );

    const fechaFormat = formatDateDDMMYYYY(m.fecha);
    const camp = m.campana || an?.campana || '-';
    const movTipo = (m.tipoMovimiento || '').toUpperCase();
    const especie = (m.tipoAnimal || an?.tipo || 'EQUINO').toUpperCase();
    const plaza = m.plazaNumero || an?.plazaNumero || '-';
    const chip = m.identificacion1 || an?.identificacion1 || '-';
    const nombre = especie === 'BOVINO' ? (chip !== '-' ? chip : `Plaza ${plaza}`) : (m.nombreAnimal || an?.nombreAnimal || 'Sin nombre');
    const titular = m.propietario || an?.propietario || '-';
    const guia = m.numeroGuia || '-';
    const obs = m.observaciones || '-';

    // Determinar estilo de color según tipo de movimiento
    let movStyle = 'ce_mov_default';
    if (movTipo.includes('ENTRADA')) {
      movStyle = 'ce_mov_entrada';
    } else if (movTipo.includes('SALIDA')) {
      movStyle = 'ce_mov_salida';
    } else if (movTipo.includes('BAJA') || movTipo.includes('MUERTE')) {
      movStyle = 'ce_mov_baja';
    }

    const isAlt = i % 2 === 1;
    const baseCell = isAlt ? 'ce_data_alt' : 'ce_data_white';

    rowsXml += `        <table:table-row table:style-name="ro_data">
          <table:table-cell table:style-name="ce_date" office:value-type="string"><text:p>${escapeXml(fechaFormat)}</text:p></table:table-cell>
          <table:table-cell table:style-name="${baseCell}" office:value-type="string"><text:p>${escapeXml(camp)}</text:p></table:table-cell>
          <table:table-cell table:style-name="${movStyle}" office:value-type="string"><text:p>${escapeXml(movTipo)}</text:p></table:table-cell>
          <table:table-cell table:style-name="${especie === 'BOVINO' ? 'ce_bovino' : 'ce_equino'}" office:value-type="string"><text:p>${escapeXml(especie)}</text:p></table:table-cell>
          <table:table-cell table:style-name="ce_plaza" office:value-type="string"><text:p>${escapeXml(plaza)}</text:p></table:table-cell>
          <table:table-cell table:style-name="${baseCell}" office:value-type="string"><text:p>${escapeXml(nombre)}</text:p></table:table-cell>
          <table:table-cell table:style-name="ce_chip" office:value-type="string"><text:p>${escapeXml(chip)}</text:p></table:table-cell>
          <table:table-cell table:style-name="${baseCell}" office:value-type="string"><text:p>${escapeXml(titular)}</text:p></table:table-cell>
          <table:table-cell table:style-name="${baseCell}" office:value-type="string"><text:p>${escapeXml(guia)}</text:p></table:table-cell>
          <table:table-cell table:style-name="${baseCell}" office:value-type="string"><text:p>${escapeXml(obs)}</text:p></table:table-cell>
        </table:table-row>\n`;
  }

  const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
  office:version="1.2">
  <office:automatic-styles>
    <!-- Anchos de Columna -->
    <style:style style:name="co_fecha" style:family="table-column">
      <style:table-column-properties style:column-width="3.2cm"/>
    </style:style>
    <style:style style:name="co_camp" style:family="table-column">
      <style:table-column-properties style:column-width="3.2cm"/>
    </style:style>
    <style:style style:name="co_tipo" style:family="table-column">
      <style:table-column-properties style:column-width="4.2cm"/>
    </style:style>
    <style:style style:name="co_esp" style:family="table-column">
      <style:table-column-properties style:column-width="3.0cm"/>
    </style:style>
    <style:style style:name="co_plz" style:family="table-column">
      <style:table-column-properties style:column-width="3.0cm"/>
    </style:style>
    <style:style style:name="co_nom" style:family="table-column">
      <style:table-column-properties style:column-width="5.5cm"/>
    </style:style>
    <style:style style:name="co_chip" style:family="table-column">
      <style:table-column-properties style:column-width="4.8cm"/>
    </style:style>
    <style:style style:name="co_prop" style:family="table-column">
      <style:table-column-properties style:column-width="6.0cm"/>
    </style:style>
    <style:style style:name="co_guia" style:family="table-column">
      <style:table-column-properties style:column-width="4.2cm"/>
    </style:style>
    <style:style style:name="co_obs" style:family="table-column">
      <style:table-column-properties style:column-width="7.5cm"/>
    </style:style>

    <!-- Filas -->
    <style:style style:name="ro_title" style:family="table-row">
      <style:table-row-properties style:row-height="0.9cm"/>
    </style:style>
    <style:style style:name="ro_hdr" style:family="table-row">
      <style:table-row-properties style:row-height="0.8cm"/>
    </style:style>
    <style:style style:name="ro_data" style:family="table-row">
      <style:table-row-properties style:row-height="0.65cm"/>
    </style:style>

    <!-- ESTILOS DE CELDA: TODOS ALINEADOS AL CENTRO (fo:text-align="center") -->
    <!-- Título Principal -->
    <style:style style:name="ce_title" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#0b5333" fo:padding="8pt" fo:border="1pt solid #073822" style:vertical-align="middle"/>
      <style:text-properties fo:color="#ffffff" fo:font-size="13pt" fo:font-weight="bold"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- Subtítulo Oficial -->
    <style:style style:name="ce_sub" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#e8f5e9" fo:padding="5pt" fo:border="0.5pt solid #c8e6c9" style:vertical-align="middle"/>
      <style:text-properties fo:color="#1b5e20" fo:font-size="10pt" fo:font-weight="bold"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- Metadatos de Emisión -->
    <style:style style:name="ce_meta" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#f1f8e9" fo:padding="4pt" fo:border="0.5pt solid #dcedc8" style:vertical-align="middle"/>
      <style:text-properties fo:color="#2e7d32" fo:font-size="9pt" fo:font-style="italic"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- Cabecera de Columnas: Verde Oficial #008744 con texto blanco centrado -->
    <style:style style:name="ce_hdr" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#008744" fo:padding="6pt 4pt" fo:border="1pt solid #005a2d" style:vertical-align="middle"/>
      <style:text-properties fo:color="#ffffff" fo:font-size="9.5pt" fo:font-weight="bold"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- Celdas de Datos Blancas Centradas -->
    <style:style style:name="ce_data_white" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#ffffff" fo:padding="4pt" fo:border="0.5pt solid #e0e0e0" style:vertical-align="middle"/>
      <style:text-properties fo:color="#212121" fo:font-size="9pt"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- Celdas de Datos Alternas (Zebra) Centradas -->
    <style:style style:name="ce_data_alt" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#f8fbf8" fo:padding="4pt" fo:border="0.5pt solid #e0e0e0" style:vertical-align="middle"/>
      <style:text-properties fo:color="#212121" fo:font-size="9pt"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- Fecha Centrada Negrita -->
    <style:style style:name="ce_date" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#ffffff" fo:padding="4pt" fo:border="0.5pt solid #e0e0e0" style:vertical-align="middle"/>
      <style:text-properties fo:color="#374151" fo:font-size="9pt" fo:font-weight="bold"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- Plaza: Verde suave centrado negrita -->
    <style:style style:name="ce_plaza" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#e8f5e9" fo:padding="4pt" fo:border="0.5pt solid #c8e6c9" style:vertical-align="middle"/>
      <style:text-properties fo:color="#1b5e20" fo:font-size="9.5pt" fo:font-weight="bold"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- Chip: Centrado monoespaciado -->
    <style:style style:name="ce_chip" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#ffffff" fo:padding="4pt" fo:border="0.5pt solid #e0e0e0" style:vertical-align="middle"/>
      <style:text-properties fo:color="#111827" fo:font-size="8.5pt" fo:font-weight="bold"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- Especie Equino: Morado suave centrado -->
    <style:style style:name="ce_equino" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#f3e5f5" fo:padding="4pt" fo:border="0.5pt solid #e1bee7" style:vertical-align="middle"/>
      <style:text-properties fo:color="#6a1b9a" fo:font-size="8.5pt" fo:font-weight="bold"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- Especie Bovino: Añil suave centrado -->
    <style:style style:name="ce_bovino" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#ede7f6" fo:padding="4pt" fo:border="0.5pt solid #d1c4e9" style:vertical-align="middle"/>
      <style:text-properties fo:color="#4527a0" fo:font-size="8.5pt" fo:font-weight="bold"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- ENTRADA: Verde esmeralda suave centrado negrita -->
    <style:style style:name="ce_mov_entrada" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#d4edda" fo:padding="4pt" fo:border="0.5pt solid #c3e6cb" style:vertical-align="middle"/>
      <style:text-properties fo:color="#155724" fo:font-size="9pt" fo:font-weight="bold"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- SALIDA: Amarillo/Ámbar suave centrado negrita -->
    <style:style style:name="ce_mov_salida" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#fff3cd" fo:padding="4pt" fo:border="0.5pt solid #ffeeba" style:vertical-align="middle"/>
      <style:text-properties fo:color="#856404" fo:font-size="9pt" fo:font-weight="bold"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- BAJA / MUERTE: Rojo suave centrado negrita -->
    <style:style style:name="ce_mov_baja" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#f8d7da" fo:padding="4pt" fo:border="0.5pt solid #f5c6cb" style:vertical-align="middle"/>
      <style:text-properties fo:color="#721c24" fo:font-size="9pt" fo:font-weight="bold"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>

    <!-- Movimiento Default: Gris suave centrado -->
    <style:style style:name="ce_mov_default" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#f1f3f4" fo:padding="4pt" fo:border="0.5pt solid #dadce0" style:vertical-align="middle"/>
      <style:text-properties fo:color="#3c4043" fo:font-size="9pt" fo:font-weight="bold"/>
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>
  </office:automatic-styles>

  <office:body>
    <office:spreadsheet>
      <table:table table:name="Libro Cronologico">
        <!-- Declaración de Columnas con Anchos -->
        <table:table-column table:style-name="co_fecha"/>
        <table:table-column table:style-name="co_camp"/>
        <table:table-column table:style-name="co_tipo"/>
        <table:table-column table:style-name="co_esp"/>
        <table:table-column table:style-name="co_plz"/>
        <table:table-column table:style-name="co_nom"/>
        <table:table-column table:style-name="co_chip"/>
        <table:table-column table:style-name="co_prop"/>
        <table:table-column table:style-name="co_guia"/>
        <table:table-column table:style-name="co_obs"/>

        <!-- Fila 1: Título Institucional (Celdas combinadas) -->
        <table:table-row table:style-name="ro_title">
          <table:table-cell table:style-name="ce_title" office:value-type="string" table:number-columns-spanned="10">
            <text:p>AYUNTAMIENTO DE HINOJOS · CONTROL GANADERO MARISMA DE HINOJOS</text:p>
          </table:table-cell>
        </table:table-row>

        <!-- Fila 2: Subtítulo Libro Cronológico -->
        <table:table-row table:style-name="ro_hdr">
          <table:table-cell table:style-name="ce_sub" office:value-type="string" table:number-columns-spanned="10">
            <text:p>LIBRO CRONOLÓGICO DE MOVIMIENTOS · REGISTRO OFICIAL DE ENTRADAS Y SALIDAS</text:p>
          </table:table-cell>
        </table:table-row>

        <!-- Fila 3: Metadatos y Fecha de Emisión -->
        <table:table-row table:style-name="ro_hdr">
          <table:table-cell table:style-name="ce_meta" office:value-type="string" table:number-columns-spanned="10">
            <text:p>Fecha de emisión: ${escapeXml(exportDate)} · Total de movimientos exportados: ${movements.length}</text:p>
          </table:table-cell>
        </table:table-row>

        <!-- Fila 4: Separador en blanco -->
        <table:table-row/>

        <!-- Fila 5: Encabezados de Columna -->
        <table:table-row table:style-name="ro_hdr">
          <table:table-cell table:style-name="ce_hdr" office:value-type="string"><text:p>FECHA</text:p></table:table-cell>
          <table:table-cell table:style-name="ce_hdr" office:value-type="string"><text:p>CAMPAÑA</text:p></table:table-cell>
          <table:table-cell table:style-name="ce_hdr" office:value-type="string"><text:p>TIPO MOVIMIENTO</text:p></table:table-cell>
          <table:table-cell table:style-name="ce_hdr" office:value-type="string"><text:p>ESPECIE</text:p></table:table-cell>
          <table:table-cell table:style-name="ce_hdr" office:value-type="string"><text:p>Nº PLAZA</text:p></table:table-cell>
          <table:table-cell table:style-name="ce_hdr" office:value-type="string"><text:p>NOMBRE / IDENTIFICACIÓN</text:p></table:table-cell>
          <table:table-cell table:style-name="ce_hdr" office:value-type="string"><text:p>CROTAL / MICROCHIP</text:p></table:table-cell>
          <table:table-cell table:style-name="ce_hdr" office:value-type="string"><text:p>PROPIETARIO</text:p></table:table-cell>
          <table:table-cell table:style-name="ce_hdr" office:value-type="string"><text:p>GUÍA SANITARIA</text:p></table:table-cell>
          <table:table-cell table:style-name="ce_hdr" office:value-type="string"><text:p>OBSERVACIONES</text:p></table:table-cell>
        </table:table-row>

        <!-- Filas de Datos -->
${rowsXml}
      </table:table>
    </office:spreadsheet>
  </office:body>
</office:document-content>`;

  zip.file('content.xml', contentXml);

  // 5. Generar y disparar descarga
  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.oasis.opendocument.spreadsheet',
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const fileName = `Libro_Cronologico_Movimientos_${now.toISOString().slice(0, 10)}.ods`;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
