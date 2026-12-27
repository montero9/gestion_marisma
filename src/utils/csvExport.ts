import { Animal, AnimalType } from '../types/marisma';

/**
 * Exportación CSV de respaldo (UTF-8 con BOM, separador ';') compatible con Excel.
 * Incluye protección frente a CSV/formula injection y omite el nombre en bovinos.
 */
export function exportAnimalsToExcelCSV(animals: Animal[], tipo: AnimalType, campana: string): void {
  const headers =
    tipo === 'BOVINO'
      ? [
          'Nº PLAZA',
          'NOMBRE (PROPIETARIO)',
          'CROTAL OFICIAL',
          'CROTAL 2 / REGA',
          'SEXO',
          'FN',
          'CAPA',
          'FECHA UL RV',
          'ESTADO EN MARISMA',
          'PROPIETARIO RASTRA',
          'CROTAL RASTRA',
          'UELN RASTRA',
          'NOMBRE RASTRA',
          'SEX RSTRA',
          'FN RASTRA',
          'CAPA RASTRA',
          'F ENTRD',
          'F SALIDA',
        ]
      : [
          'Nº PLAZA',
          'NOMBRE (PROPIETARIO)',
          'IDENTIFICACION 1 (CHIP)',
          'IDENTIFICACION 2 (UELN)',
          'NOMBRE ANIMAL',
          'SEXO',
          'FN',
          'CAPA',
          'FECHA UL RV',
          'ESTADO EN MARISMA',
          'PROPIETARIO RASTRA',
          'RASTRAS CHIP',
          'UELN RASTRA',
          'NOMBRE RASTRA',
          'SEX RSTRA',
          'FN RASTRA',
          'CAPA RASTRA',
          'F ENTRD',
          'F SALIDA',
        ];

  const formatCsvCell = (raw: unknown): string => {
    let str = String(raw ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
  };

  const rows = animals.map((a) => {
    const r = a.rastra;
    const baseRow = [
      formatCsvCell(a.plazaNumero),
      formatCsvCell(a.propietario),
      formatCsvCell(a.identificacion1),
      formatCsvCell(a.identificacion2),
    ];
    if (tipo === 'EQUINO') {
      baseRow.push(formatCsvCell(a.nombreAnimal));
    }
    baseRow.push(
      formatCsvCell(a.sexo),
      formatCsvCell(a.fechaNacimiento),
      formatCsvCell(a.capa),
      formatCsvCell(a.fechaUltimaRevision || ''),
      formatCsvCell(a.estadoPresencia),
      formatCsvCell(r?.propietarioRastra || ''),
      formatCsvCell(r?.rastrasChip || ''),
      formatCsvCell(r?.ueln || ''),
      formatCsvCell(r?.nombre || ''),
      formatCsvCell(r?.sexo || ''),
      formatCsvCell(r?.fechaNacimiento || ''),
      formatCsvCell(r?.capa || ''),
      formatCsvCell(r?.fechaEntrada || ''),
      formatCsvCell(r?.fechaSalida || '')
    );
    return baseRow.join(';');
  });

  const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `Marisma_Hinojos_${tipo}_${campana.replace('/', '-')}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
