import { AnimalType, PigganAnimalRecord } from '../types/marisma';
import {
  downloadPigganExcel,
  normalizeDni,
  normalizeName,
  PigganComparisonResult,
} from './pigganComparison';

export interface HydratedChatTable {
  directive: string;
  title: string;
  headers: string[];
  rows: string[][];
  csvFilename: string;
}

export function hydratePigganTableDirective(params: {
  rawDirectiveArg: string;
  especie: AnimalType;
  campana: string;
  pigganAnimals: PigganAnimalRecord[];
  comparison: PigganComparisonResult;
}): HydratedChatTable | null {
  const { rawDirectiveArg, especie, campana, pigganAnimals, comparison } = params;
  const cleanArg = rawDirectiveArg.trim();
  const colonIdx = cleanArg.indexOf(':');
  const key = (colonIdx >= 0 ? cleanArg.slice(0, colonIdx) : cleanArg).trim().toUpperCase();
  const param = colonIdx >= 0 ? cleanArg.slice(colonIdx + 1).trim() : '';
  const slugCampana = campana.replace(/[^a-zA-Z0-9-_]/g, '_');

  const mapOwnerRows = (owners: typeof comparison.owners): string[][] =>
    owners.map((o, idx) => [
      String(idx + 1),
      o.dniCif || '—',
      o.nombreDisplay,
      o.status,
      String(o.totalPiggan),
      String(o.totalMarisma),
      String(o.soloPiggan),
    ]);

  const mapComparisonItems = (items: typeof comparison.items): string[][] =>
    items.map((it, idx) => {
      const pg = it.piggan;
      const m = it.marisma;
      const chip = pg?.identificadorPrincipal || m?.identificacion1 || '—';
      const sec = pg?.identificadorSecundario || m?.identificacion2 || '—';
      const nombre = pg?.nombre || m?.nombre || '—';
      const titular = pg?.propietarioNombre || m?.propietarioNombre || '—';
      const dni = pg?.propietarioDniCif || m?.propietarioDniCif || '—';
      const plaza = m ? `${m.plazaNumero} (${m.estadoPresencia || ''})` : 'Sin plaza';
      if (especie === 'EQUINO') {
        return [String(idx + 1), chip, sec, nombre, titular, dni, plaza];
      }
      return [String(idx + 1), chip, pg?.sexo || m?.sexo || '—', titular, dni, plaza];
    });

  const itemHeaders =
    especie === 'EQUINO'
      ? ['#', 'Chip / ID Principal', 'T.S. Equina / UELN', 'Nombre', 'Propietario', 'DNI / CIF', 'Plaza Marisma']
      : ['#', 'Crotal Oficial', 'Sexo', 'Titular', 'DNI / CIF', 'Plaza Marisma'];

  switch (key) {
    case 'TITULARES_SIN_PLAZA': {
      const list = comparison.owners.filter((o) => o.status === 'SIN_PLAZA_EN_MARISMA');
      return {
        directive: cleanArg,
        title: `Titulares en PIGGAN sin ninguna plaza en Marisma (${list.length})`,
        headers: ['#', 'DNI / CIF', 'Titular', 'Estado', 'En PIGGAN', 'En Marisma', 'Sin plaza'],
        rows: mapOwnerRows(list),
        csvFilename: `piggan_${especie.toLowerCase()}_titulares_sin_plaza_${slugCampana}.csv`,
      };
    }

    case 'TITULARES_CON_ANIMALES_SIN_PLAZA': {
      const list = comparison.owners.filter((o) => o.soloPiggan > 0);
      return {
        directive: cleanArg,
        title: `Titulares con animales en PIGGAN sin plaza en Marisma (${list.length})`,
        headers: ['#', 'DNI / CIF', 'Titular', 'Estado', 'Total PIGGAN', 'Total Marisma', 'Animales sin plaza'],
        rows: mapOwnerRows(list),
        csvFilename: `piggan_${especie.toLowerCase()}_titulares_con_animales_sin_plaza_${slugCampana}.csv`,
      };
    }

    case 'TITULARES_DISCREPANCIAS': {
      const list = comparison.owners.filter((o) => o.status !== 'CUADRADO');
      return {
        directive: cleanArg,
        title: `Titulares con discrepancias entre PIGGAN y Marisma (${list.length})`,
        headers: ['#', 'DNI / CIF', 'Titular', 'Estado', 'En PIGGAN', 'En Marisma', 'Solo PIGGAN'],
        rows: mapOwnerRows(list),
        csvFilename: `piggan_${especie.toLowerCase()}_titulares_discrepancias_${slugCampana}.csv`,
      };
    }

    case 'TITULARES_SIN_PIGGAN': {
      const list = comparison.owners.filter((o) => o.status === 'SIN_ANIMALES_EN_PIGGAN');
      return {
        directive: cleanArg,
        title: `Titulares con plaza en Marisma y sin animales en PDF PIGGAN (${list.length})`,
        headers: ['#', 'DNI / CIF', 'Titular', 'Estado', 'En PIGGAN', 'En Marisma', 'Solo PIGGAN'],
        rows: mapOwnerRows(list),
        csvFilename: `piggan_${especie.toLowerCase()}_titulares_sin_piggan_${slugCampana}.csv`,
      };
    }

    case 'TITULARES_TODOS': {
      return {
        directive: cleanArg,
        title: `Todos los titulares de la comparativa (${comparison.owners.length})`,
        headers: ['#', 'DNI / CIF', 'Titular', 'Estado', 'En PIGGAN', 'En Marisma', 'Solo PIGGAN'],
        rows: mapOwnerRows(comparison.owners),
        csvFilename: `piggan_${especie.toLowerCase()}_titulares_todos_${slugCampana}.csv`,
      };
    }

    case 'ANIMALES_SOLO_PIGGAN': {
      const list = comparison.items.filter((i) => i.category === 'SOLO_PIGGAN');
      return {
        directive: cleanArg,
        title: `Animales en PDF PIGGAN sin plaza en Marisma (${list.length})`,
        headers: itemHeaders,
        rows: mapComparisonItems(list),
        csvFilename: `piggan_${especie.toLowerCase()}_animales_solo_piggan_${slugCampana}.csv`,
      };
    }

    case 'ANIMALES_SOLO_MARISMA': {
      const list = comparison.items.filter((i) => i.category === 'SOLO_MARISMA');
      return {
        directive: cleanArg,
        title: `Animales con plaza en Marisma ausentes en PDF PIGGAN (${list.length})`,
        headers: itemHeaders,
        rows: mapComparisonItems(list),
        csvFilename: `piggan_${especie.toLowerCase()}_animales_solo_marisma_${slugCampana}.csv`,
      };
    }

    case 'ANIMALES_DISTINTO_TITULAR': {
      const list = comparison.items.filter((i) => i.category === 'DISTINTO_TITULAR');
      return {
        directive: cleanArg,
        title: `Animales con distinto titular entre PIGGAN y Marisma (${list.length})`,
        headers: ['#', 'Chip / Crotal', 'Nombre', 'Titular PIGGAN', 'DNI PIGGAN', 'Plaza Marisma', 'Titular Marisma', 'DNI Marisma'],
        rows: list.map((it, idx) => [
          String(idx + 1),
          it.piggan?.identificadorPrincipal || it.marisma?.identificacion1 || '—',
          it.piggan?.nombre || it.marisma?.nombre || '—',
          it.piggan?.propietarioNombre || '—',
          it.piggan?.propietarioDniCif || '—',
          it.marisma?.plazaNumero || '—',
          it.marisma?.propietarioNombre || '—',
          it.marisma?.propietarioDniCif || '—',
        ]),
        csvFilename: `piggan_${especie.toLowerCase()}_distinto_titular_${slugCampana}.csv`,
      };
    }

    case 'ANIMALES_COINCIDENTES': {
      const list = comparison.items.filter((i) => i.category === 'COINCIDENTE_EXACTO');
      return {
        directive: cleanArg,
        title: `Animales coincidentes exactos (${list.length})`,
        headers: itemHeaders,
        rows: mapComparisonItems(list),
        csvFilename: `piggan_${especie.toLowerCase()}_coincidentes_${slugCampana}.csv`,
      };
    }

    case 'EQUINOS_SUPUESTAMENTE_LOCALIZADO': {
      const list = pigganAnimals.filter((a) => (a.estadoActual || '').includes('SUPUESTAMENTE'));
      return {
        directive: cleanArg,
        title: `Equinos en estado SUPUESTAMENTE LOCALIZADO (${list.length})`,
        headers: ['#', 'Chip / ID Principal', 'T.S. Equina', 'Nombre', 'Sexo', 'Propietario', 'DNI / CIF'],
        rows: list.map((a, idx) => [
          String(idx + 1),
          a.identificadorPrincipal || '—',
          a.identificadorSecundario || '—',
          a.nombre || '—',
          a.sexo || '—',
          a.propietarioNombre || '—',
          a.propietarioDniCif || '—',
        ]),
        csvFilename: `piggan_equino_supuestamente_localizado.csv`,
      };
    }

    case 'BOVINOS_SIN_LENGUA_AZUL': {
      const list = pigganAnimals.filter((a) => !a.vacunadoLenguaAzul);
      return {
        directive: cleanArg,
        title: `Bovinos sin constancia de Lengua Azul (${list.length})`,
        headers: ['#', 'Crotal Oficial', 'Sexo', 'F. Nacimiento', 'F. Incorp.', 'Titular', 'DNI / CIF'],
        rows: list.map((a, idx) => [
          String(idx + 1),
          a.identificadorPrincipal || '—',
          a.sexo || '—',
          a.fechaNacimiento || '—',
          a.fechaEntradaExplotacion || '—',
          a.propietarioNombre || '—',
          a.propietarioDniCif || '—',
        ]),
        csvFilename: `piggan_bovino_sin_lengua_azul.csv`,
      };
    }

    case 'BOVINOS_VACUNADOS_LENGUA_AZUL': {
      const list = pigganAnimals.filter((a) => Boolean(a.vacunadoLenguaAzul));
      return {
        directive: cleanArg,
        title: `Bovinos vacunados de Lengua Azul (${list.length})`,
        headers: ['#', 'Crotal Oficial', 'Sexo', 'Fecha Vacuna', 'Titular', 'DNI / CIF'],
        rows: list.map((a, idx) => [
          String(idx + 1),
          a.identificadorPrincipal || '—',
          a.sexo || '—',
          a.fechaVacunacionLenguaAzul || 'Sí (sin fecha)',
          a.propietarioNombre || '—',
          a.propietarioDniCif || '—',
        ]),
        csvFilename: `piggan_bovino_vacunados_lengua_azul.csv`,
      };
    }

    case 'BOVINOS_BAJA': {
      const list = pigganAnimals.filter((a) => Boolean(a.bajaAnimal && a.bajaAnimal.trim()));
      return {
        directive: cleanArg,
        title: `Bovinos con marca de Baja Animal (${list.length})`,
        headers: ['#', 'Crotal Oficial', 'Baja', 'Titular', 'DNI / CIF'],
        rows: list.map((a, idx) => [
          String(idx + 1),
          a.identificadorPrincipal || '—',
          a.bajaAnimal || '—',
          a.propietarioNombre || '—',
          a.propietarioDniCif || '—',
        ]),
        csvFilename: `piggan_bovino_baja.csv`,
      };
    }

    case 'ANIMALES_ALERTAS': {
      const list = pigganAnimals.filter((a) => a.alertas && a.alertas.length > 0);
      return {
        directive: cleanArg,
        title: `Registros del PDF con advertencias de lectura (${list.length})`,
        headers: ['#', 'Pág', 'ID Principal', 'ID Sec.', 'Titular', 'DNI / CIF', 'Alertas'],
        rows: list.map((a, idx) => [
          String(idx + 1),
          String(a.paginaPdf),
          a.identificadorPrincipal || '—',
          a.identificadorSecundario || '—',
          a.propietarioNombre || '—',
          a.propietarioDniCif || '—',
          (a.alertas || []).join('; '),
        ]),
        csvFilename: `piggan_${especie.toLowerCase()}_alertas.csv`,
      };
    }

    case 'ANIMALES_TITULAR': {
      if (!param) return null;
      const paramDni = normalizeDni(param);
      const paramName = normalizeName(param);
      const matched = comparison.items.filter((it) => {
        const dni1 = normalizeDni(it.piggan?.propietarioDniCif);
        const dni2 = normalizeDni(it.marisma?.propietarioDniCif);
        if (paramDni && (dni1 === paramDni || dni2 === paramDni)) return true;
        const n1 = normalizeName(it.piggan?.propietarioNombre);
        const n2 = normalizeName(it.marisma?.propietarioNombre);
        return (paramName && n1.includes(paramName)) || (paramName && n2.includes(paramName));
      });
      return {
        directive: cleanArg,
        title: `Animales de "${param}" (${matched.length})`,
        headers: ['#', 'Estado Cruce', ...itemHeaders.slice(1)],
        rows: matched.map((it, idx) => {
          const base = mapComparisonItems([it])[0];
          return [String(idx + 1), it.category, ...base.slice(1)];
        }),
        csvFilename: `piggan_${especie.toLowerCase()}_titular_${slugCampana}.csv`,
      };
    }

    default:
      return null;
  }
}

export function formatHydratedTableAsText(table: HydratedChatTable): string {
  const headerLine = table.headers.join('\t');
  const rowLines = table.rows.map((r) => r.join('\t'));
  return `${table.title}\n${headerLine}\n${rowLines.join('\n')}`;
}

export function exportHydratedTableCsv(table: HydratedChatTable) {
  void downloadPigganExcel(table.csvFilename, table.headers, table.rows, table.title);
}
