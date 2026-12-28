import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { sanitizeSpreadsheetCellText, escapeSpreadsheetXml } from '../src/utils/spreadsheetSafety';
import { generateEntradaXlsx } from '../server/services/xlsxEntradasService';
import {
  isSafeDocumentUrl,
  isSafeInlineFileData,
  sanitizeAnimalDocuments,
} from '../server/repositories/helpers';
import { extensionMatchesMime } from '../server/utils/routeHelpers';
import { encryptPassword, decryptPassword } from '../server/services/emailService';
import type { EntradaRemesa } from '../src/types/marisma';

describe('spreadsheetSafety (MED-05)', () => {
  it('neutraliza prefijos de fórmula y elimina caracteres de control XML 1.0', () => {
    expect(sanitizeSpreadsheetCellText('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(sanitizeSpreadsheetCellText('+1+1')).toBe("'+1+1");
    expect(sanitizeSpreadsheetCellText('-CMD|calc')).toBe("'-CMD|calc");
    expect(sanitizeSpreadsheetCellText('@HYPERLINK("http://x")')).toBe("'@HYPERLINK(\"http://x\")");
    // Un guion suelto usado como placeholder vacío no debe prefijarse
    expect(sanitizeSpreadsheetCellText('-')).toBe('-');
    // Caracteres de control XML 1.0 eliminados
    expect(sanitizeSpreadsheetCellText('HOLA\u0000\u0008\u000BMUNDO')).toBe('HOLAMUNDO');
    expect(escapeSpreadsheetXml('<b>&=</b>')).toBe('&lt;b&gt;&amp;=&lt;/b&gt;');
  });

  it('trata metacaracteres $ como texto literal en generateEntradaXlsx', async () => {
    const remesa: EntradaRemesa = {
      id: 'rem-test-dollar',
      campana: '2026-2027',
      tipoRemesa: 'ORDINARIA',
      tituloOficial: "PERMISOS $' $& $` TEST",
      fechas: ['2026-12-20'],
      diasTexto: 'Domingo 20 de diciembre',
      estado: 'BORRADOR',
      creadoEn: new Date().toISOString(),
      actualizadoEn: new Date().toISOString(),
      personas: [
        {
          id: 'p1',
          remesaId: 'rem-test-dollar',
          diaSemana: 'DOMINGO',
          fecha: '2026-12-20',
          esTitular: true,
          nombreApellidos: '=HYPERLINK("https://evil.invalid")',
          faena: 'REPASAR',
          finca: 'MARISMA DE HINOJOS',
          ordenFila: 0,
          animales: [],
        },
      ],
    };

    const buffer = await generateEntradaXlsx(remesa);
    const zip = await JSZip.loadAsync(buffer);
    const sheetXml = await zip.file('xl/worksheets/sheet1.xml')!.async('string');

    expect(sheetXml).toContain("PERMISOS $&apos; $&amp; $` TEST");
    expect(sheetXml).toContain("&apos;=HYPERLINK(&quot;HTTPS://EVIL.INVALID&quot;)");
  });
});

describe('sanitizeAnimalDocuments (ALT-08)', () => {
  it('permite rutas internas y data URLs seguras, y descarta URLs externas o SVG/HTML', () => {
    expect(isSafeDocumentUrl('/uploads/documents/animal1_123_doc.pdf')).toBe(true);
    expect(isSafeDocumentUrl('/uploads/documents/cualquier_nombre.jpg')).toBe(true);
    expect(isSafeDocumentUrl('https://evil.invalid/steal.pdf')).toBe(false);
    expect(isSafeDocumentUrl('/uploads/documents/../secret.env')).toBe(false);

    expect(isSafeInlineFileData('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isSafeInlineFileData('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isSafeInlineFileData('javascript:alert(1)')).toBe(false);

    const cleaned = sanitizeAnimalDocuments([
      { id: '1', nombre: 'ok.pdf', tipo: 'OTRO', fechaSubida: '01/01/2026', tamano: '10 KB', url: '/uploads/documents/doc_1.pdf' },
      { id: '2', nombre: 'ext.pdf', tipo: 'OTRO', fechaSubida: '01/01/2026', tamano: '10 KB', url: 'https://attacker.invalid/x.pdf' },
      { id: '3', nombre: 'xss.svg', tipo: 'OTRO', fechaSubida: '01/01/2026', tamano: '10 KB', fileData: 'data:image/svg+xml;base64,PHN2Zz4=' },
    ]);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0].id).toBe('1');
  });
});

describe('extensionMatchesMime (MED-03)', () => {
  it('comprueba correspondencia entre extensión y tipo MIME', () => {
    expect(extensionMatchesMime('guia.pdf', 'application/pdf')).toBe(true);
    expect(extensionMatchesMime('foto.JPG', 'image/jpeg')).toBe(true);
    expect(extensionMatchesMime('foto.jpeg', 'image/jpeg')).toBe(true);
    expect(extensionMatchesMime('img.png', 'image/png')).toBe(true);
    expect(extensionMatchesMime('backup.zip', 'application/zip')).toBe(true);
    expect(extensionMatchesMime('script.html', 'application/pdf')).toBe(false);
    expect(extensionMatchesMime('foto.svg', 'image/png')).toBe(false);
  });
});

describe('encryptPassword / decryptPassword (MED-04)', () => {
  it('cifra y descifra con AES-256-GCM y rechaza formatos truncados o manipulados', () => {
    const encrypted = encryptPassword('SecretoPrueba2026!');
    expect(encrypted.startsWith('enc:')).toBe(true);
    expect(decryptPassword(encrypted)).toBe('SecretoPrueba2026!');

    const parts = encrypted.split(':');
    // Tag truncado -> debe fallar limpiamente devolviendo ''
    expect(decryptPassword(`${parts[0]}:${parts[1]}:${parts[2].slice(0, 8)}:${parts[3]}`)).toBe('');
    // IV truncado -> debe fallar limpiamente devolviendo ''
    expect(decryptPassword(`${parts[0]}:${parts[1].slice(0, 8)}:${parts[2]}:${parts[3]}`)).toBe('');
    // Número incorrecto de segmentos
    expect(decryptPassword('enc:solo:dos')).toBe('');
  });
});
