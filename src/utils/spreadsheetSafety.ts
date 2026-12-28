/**
 * Sanitiza texto para celdas XML de hojas de cálculo (XLSX / ODS):
 * - Elimina caracteres de control inválidos en XML 1.0.
 * - Neutraliza inyección de fórmulas (prefijando comilla simple si empieza por
 *   =, +, @, tab, CR o - seguido de texto no vacío), preservando el guion suelto "-".
 */
export function sanitizeSpreadsheetCellText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let str = String(raw).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
  if (/^[=+@\t\r]/.test(str) || /^-(?=\S)/.test(str)) {
    str = `'${str}`;
  }
  return str;
}

/**
 * Escapa texto de celda para XML 1.0 aplicando sanitización previa contra fórmulas y control chars.
 */
export function escapeSpreadsheetXml(raw: unknown): string {
  return sanitizeSpreadsheetCellText(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
