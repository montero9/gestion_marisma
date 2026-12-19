import {
  AnimalType,
  PigganAnimalRecord,
  PigganImportMeta,
} from '../types/marisma';
import {
  normalizeName,
  PigganComparisonResult,
  PigganPdfStats,
} from './pigganComparison';

export interface BuildPigganChatContextParams {
  especie: AnimalType;
  meta: PigganImportMeta | null;
  pigganAnimals: PigganAnimalRecord[];
  pdfStats: PigganPdfStats;
  comparison: PigganComparisonResult;
  campana: string;
  soloDentro: boolean;
  incluirSementales: boolean;
  incluirRastras: boolean;
  userQuery: string;
}

const ANIMAL_KEYWORDS = [
  'animal',
  'caballo',
  'yegua',
  'potro',
  'rastra',
  'semental',
  'vaca',
  'toro',
  'terner',
  'bovino',
  'equino',
  'chip',
  'microchip',
  'crotal',
  'ueln',
  'hi0',
  'hin',
  'es0',
  'lengua azul',
  'vacun',
  'baja',
  'localizado',
  'supuestamente',
  'morfotipo',
  'capa',
  'madre',
  'nacimiento',
  'edad',
  'sexo',
  'hembra',
  'macho',
  'solo piggan',
  'solo en piggan',
  'solo marisma',
  'solo en marisma',
  'alerta',
  'cuales',
  'cuáles',
];

function formatTopBuckets(buckets: Array<{ label: string; count: number; percentage: number }>, limit = 8): string {
  if (!buckets || buckets.length === 0) return 'Sin datos';
  return buckets
    .slice(0, limit)
    .map((b) => `${b.label}: ${b.count} (${b.percentage}%)`)
    .join(' | ');
}

function needsAnimalDetail(queryNorm: string): boolean {
  if (ANIMAL_KEYWORDS.some((kw) => queryNorm.includes(kw))) return true;
  const asksAboutOwnersOnly =
    /\b(titular|titulares|propietario|propietarios|ganadero|ganaderos|socio|socios)\b/.test(queryNorm);
  if (!asksAboutOwnersOnly && /\b(plaza|plazas|distinto titular|coincidente|falta|sobra)\b/.test(queryNorm)) {
    return true;
  }
  return false;
}

/**
 * Construye un contexto compacto, exacto y económico en tokens con estadísticas,
 * tabla completa de titulares y detalle de animales bajo demanda.
 */
export function buildPigganChatContext(params: BuildPigganChatContextParams): {
  contextText: string;
  includedAnimalRows: number;
  scopeNote: string;
} {
  const {
    especie,
    meta,
    pigganAnimals,
    pdfStats,
    comparison,
    campana,
    soloDentro,
    incluirSementales,
    incluirRastras,
    userQuery,
  } = params;

  const { summary } = comparison;
  const sections: string[] = [];

  sections.push(
    `[CONTEXTO GENERAL]
Especie activa: ${especie}
Archivo PDF PIGGAN: ${meta?.archivoNombre || 'No especificado'}
Fecha documento PDF: ${meta?.fechaDocumento || 'No consta'}
Fecha carga en sistema: ${meta?.fechaImportacion ? new Date(meta.fechaImportacion).toLocaleString('es-ES') : 'No consta'}
Código explotación PDF: ${meta?.explotacionCodigo || 'No consta'}
Campaña Marisma comparada: ${campana}
Filtros comparativa activos: soloDentro=${soloDentro ? 'SI' : 'NO'}, incluirSementales=${incluirSementales ? 'SI' : 'NO'}${especie === 'EQUINO' ? `, incluirRastras=${incluirRastras ? 'SI' : 'NO'}` : ''}`
  );

  const speciesStatsLine =
    especie === 'EQUINO'
      ? `Localizados: ${pdfStats.localizados} | Supuestamente localizados: ${pdfStats.supuestamenteLocalizados} | Morfotipos: ${formatTopBuckets(pdfStats.morfotipos)} | Capas: ${formatTopBuckets(pdfStats.capas)} | Orígenes: ${formatTopBuckets(pdfStats.origenes)}`
      : `Vacunados Lengua Azul: ${pdfStats.vacunadosLenguaAzul} | Sin constancia Lengua Azul: ${pdfStats.sinLenguaAzul} | Con Baja Animal marcada: ${pdfStats.conBajaMarcada} | Nacidos en explotación: ${pdfStats.nacidosEnExplotacion} | Incorporados externos: ${pdfStats.incorporadosExternos}`;

  sections.push(
    `[ESTADÍSTICAS EXACTAS DEL PDF PIGGAN]
Total animales PDF: ${pdfStats.total} (Con ID principal: ${pdfStats.withChipOrCrotal}, Sin ID principal: ${pdfStats.withoutPrimaryId}, Con alertas lectura: ${pdfStats.withWarnings})
Sexo PDF: Hembras=${pdfStats.hembras}, Machos=${pdfStats.machos}, Sin especificar=${pdfStats.sexoSinEspecificar}
Titulares distintos en PDF: ${pdfStats.uniqueOwners}
Tramos edad: ${formatTopBuckets(pdfStats.tramosEdad)}
Detalle especie: ${speciesStatsLine}`
  );

  sections.push(
    `[RESUMEN COMPARATIVO EXACTA (PIGGAN vs CENSO MARISMA CAMPAÑA ${campana})]
Total animales PIGGAN: ${summary.totalPiggan}
Total unidades Marisma comparadas: ${summary.totalMarisma}
Porcentaje coincidencia exacta: ${summary.porcentajeCoincidencia}%
Coincidentes exactos (mismo ID y mismo titular): ${summary.coincidentesExactos}
Distinto titular (mismo animal, distinto propietario): ${summary.distintoTitular}
Solo en PIGGAN (no figuran en nuestra app/campaña): ${summary.soloPiggan}
Solo en Marisma (tienen plaza pero no aparecen en PDF): ${summary.soloMarisma}
Titulares en PIGGAN: ${summary.titularesEnPiggan}
Titulares con plaza en Marisma: ${summary.titularesConPlazaMarisma}
Titulares en PIGGAN SIN NINGUNA PLAZA en Marisma (SIN_PLAZA_EN_MARISMA): ${summary.titularesSinPlaza}
Titulares con plaza en Marisma SIN animales en PIGGAN (SIN_ANIMALES_EN_PIGGAN): ${summary.titularesSinAnimalesPiggan}`
  );

  // Tabla completa compacta de propietarios (siempre incluida para 100% precisión en preguntas de titulares)
  const ownersHeader =
    'DNI_CIF|TITULAR|ENTIDAD|ESTADO_TITULAR|EN_PIGGAN|EN_MARISMA|COINCIDEN|DISTINTO_TITULAR|SOLO_PIGGAN|SOLO_MARISMA';
  const ownersRows = comparison.owners.map((o) =>
    [
      o.dniCif || '-',
      o.nombreDisplay,
      o.esEntidadAsociacion ? 'SI' : 'NO',
      o.status,
      o.totalPiggan,
      o.totalMarisma,
      o.coincidentesExactos,
      o.distintoTitular,
      o.soloPiggan,
      o.soloMarisma,
    ].join('|')
  );
  sections.push(
    `[TABLA COMPLETA DE TITULARES / PROPIETARIOS (${comparison.owners.length} filas) — Leyenda: ESTADO_TITULAR=SIN_PLAZA_EN_MARISMA significa 0 plazas asignadas en Marisma; SOLO_PIGGAN es el nº exacto de animales de ese titular que están en PIGGAN sin plaza en Marisma]\n${ownersHeader}\n${ownersRows.join('\n')}`
  );

  // Detectar intención con expresiones naturales
  const queryNorm = normalizeName(userQuery || '').toLowerCase();
  const asksNoPlaza =
    /\b(sin\s+plaza|no\s+tienen?\s+plaza|sin\s+adjudic|no\s+adjudic)\b/.test(queryNorm) ||
    queryNorm.includes('solo piggan') ||
    queryNorm.includes('solo en piggan');
  const asksSoloMarisma =
    queryNorm.includes('solo marisma') ||
    queryNorm.includes('solo en marisma') ||
    /\b(faltan|no\s+(?:salen?|aparecen?|constan?))\s+en\s+(?:el\s+)?(?:pdf|piggan)\b/.test(queryNorm);
  const asksDistintoTitular =
    /\b(distinto\s+titular|distinto\s+dueno|distinto\s+propietario|cambio\s+de\s+titular|cambio\s+de\s+dueno)\b/.test(queryNorm);

  // Si pregunta por animales sin plaza / propietarios sin plaza, adjuntar lista pre-agrupada exacta
  if (asksNoPlaza) {
    const ownersWithSoloPiggan = comparison.owners.filter((o) => o.soloPiggan > 0);
    const totalSum = ownersWithSoloPiggan.reduce((acc, o) => acc + o.soloPiggan, 0);
    const sinPlazaOwners = ownersWithSoloPiggan.filter((o) => o.status === 'SIN_PLAZA_EN_MARISMA');
    const partialOwners = ownersWithSoloPiggan.filter((o) => o.status !== 'SIN_PLAZA_EN_MARISMA');

    const groupedLines = ownersWithSoloPiggan.map(
      (o, idx) =>
        `${idx + 1}|${o.dniCif || '-'}|${o.nombreDisplay}|${o.status}|ANIMALES_SIN_PLAZA=${o.soloPiggan}|EN_PIGGAN=${o.totalPiggan}|EN_MARISMA=${o.totalMarisma}`
    );
    sections.push(
      `[LISTADO EXACTO DE PROPIETARIOS CON ANIMALES SIN PLAZA EN MARISMA (${ownersWithSoloPiggan.length} propietarios que suman ${totalSum} animales SOLO_PIGGAN: ${sinPlazaOwners.length} sin ninguna plaza en Marisma y ${partialOwners.length} con alguna plaza pero animales excedentes en PIGGAN)]\nNUM|DNI_CIF|TITULAR|ESTADO|ANIMALES_SIN_PLAZA|EN_PIGGAN|EN_MARISMA\n${groupedLines.join('\n')}`
    );
  }

  const specificMatchedOwner = comparison.owners.find((o) => {
    const dni = (o.dniCif || '').toLowerCase();
    const disp = normalizeName(o.nombreDisplay).toLowerCase();
    if (dni && dni.length >= 6 && queryNorm.includes(dni)) return true;
    const tokens = disp.split(' ').filter((t) => t.length >= 4);
    if (tokens.length >= 2) {
      const hits = tokens.filter((t) => queryNorm.includes(t));
      return hits.length >= 2;
    }
    return false;
  });

  // También comprobar si menciona directamente un ID concreto (chip/crotal/plaza)
  const hasExplicitAnimalCode = /\b(es\d{6,}|724\d{6,}|hi\d{2,}|hin\d{2,}|\d{12,})\b/i.test(userQuery);

  let includedAnimalRows = 0;
  let scopeNote = 'Resumen + tabla completa de propietarios';
  if (asksNoPlaza) {
    scopeNote += ' + agrupación propietarios sin plaza';
  }

  if (specificMatchedOwner || hasExplicitAnimalCode || needsAnimalDetail(queryNorm)) {
    let selectedItems = comparison.items;
    let subsetLabel = 'TODOS LOS ANIMALES DE LA COMPARATIVA';

    if (specificMatchedOwner) {
      selectedItems = specificMatchedOwner.items;
      subsetLabel = `ANIMALES DEL TITULAR ${specificMatchedOwner.nombreDisplay} (${specificMatchedOwner.dniCif || 'sin DNI'})`;
    } else if (asksDistintoTitular) {
      selectedItems = comparison.items.filter((i) => i.category === 'DISTINTO_TITULAR');
      subsetLabel = 'ANIMALES CON DISTINTO TITULAR';
    } else if (asksNoPlaza) {
      const filtered = comparison.items.filter((i) => i.category === 'SOLO_PIGGAN');
      if (filtered.length > 0) {
        selectedItems = filtered;
        subsetLabel = 'ANIMALES SOLO EN PIGGAN (SIN PLAZA EN MARISMA)';
      }
    } else if (asksSoloMarisma) {
      selectedItems = comparison.items.filter((i) => i.category === 'SOLO_MARISMA');
      subsetLabel = 'ANIMALES SOLO EN MARISMA';
    } else if (queryNorm.includes('supuestamente')) {
      selectedItems = comparison.items.filter((i) =>
        (i.piggan?.estadoActual || '').includes('SUPUESTAMENTE')
      );
      subsetLabel = 'ANIMALES EN ESTADO SUPUESTAMENTE LOCALIZADO';
    } else if (queryNorm.includes('lengua azul') || queryNorm.includes('vacun')) {
      const onlyUnvac = queryNorm.includes('sin ') || queryNorm.includes('no ');
      selectedItems = comparison.items.filter((i) => {
        if (!i.piggan) return false;
        return onlyUnvac ? !i.piggan.vacunadoLenguaAzul : true;
      });
      subsetLabel = onlyUnvac ? 'BOVINOS SIN CONSTANCIA DE LENGUA AZUL' : 'ESTADO VACUNACIÓN LENGUA AZUL';
    } else if (queryNorm.includes('alerta')) {
      selectedItems = comparison.items.filter((i) => i.piggan?.alertas && i.piggan.alertas.length > 0);
      subsetLabel = 'ANIMALES CON ALERTAS DE LECTURA';
    }

    const MAX_ROWS = 650;
    const sliced = selectedItems.slice(0, MAX_ROWS);
    includedAnimalRows = sliced.length;

    const animalHeader =
      especie === 'EQUINO'
        ? 'ESTADO_CRUCE|ID_PRIN|ID_SEC|NOMBRE|SEXO|NAC|MORFOTIPO|CAPA|EST_PIGGAN|DNI_PIGGAN|TITULAR_PIGGAN|PLAZA_MARISMA|PRES_MARISMA|TITULAR_MARISMA'
        : 'ESTADO_CRUCE|CROTAL|SEXO|NAC|INCORP|MADRE|VAC_LA|F_VAC|BAJA|DNI_PIGGAN|TITULAR_PIGGAN|PLAZA_MARISMA|PRES_MARISMA|TITULAR_MARISMA';

    const animalLines = sliced.map((it) => {
      const pg = it.piggan;
      const m = it.marisma;
      if (especie === 'EQUINO') {
        return [
          it.category,
          pg?.identificadorPrincipal || m?.identificacion1 || '',
          pg?.identificadorSecundario || m?.identificacion2 || '',
          pg?.nombre || m?.nombre || '',
          pg?.sexo || m?.sexo || '',
          pg?.fechaNacimiento || m?.fechaNacimiento || '',
          pg?.morfotipo || '',
          pg?.capa || m?.capa || '',
          pg?.estadoActual || '',
          pg?.propietarioDniCif || '',
          pg?.propietarioNombre || '',
          m?.plazaNumero || '',
          m?.estadoPresencia || '',
          m?.propietarioNombre || '',
        ].join('|');
      }
      return [
        it.category,
        pg?.identificadorPrincipal || m?.identificacion1 || '',
        pg?.sexo || m?.sexo || '',
        pg?.fechaNacimiento || m?.fechaNacimiento || '',
        pg?.fechaEntradaExplotacion || '',
        pg?.madre || '',
        pg ? (pg.vacunadoLenguaAzul ? 'SI' : 'NO') : '',
        pg?.fechaVacunacionLenguaAzul || '',
        pg?.bajaAnimal || '',
        pg?.propietarioDniCif || '',
        pg?.propietarioNombre || '',
        m?.plazaNumero || '',
        m?.estadoPresencia || '',
        m?.propietarioNombre || '',
      ].join('|');
    });

    const truncatedNotice =
      selectedItems.length > MAX_ROWS
        ? `\n[NOTA: Mostradas primeras ${MAX_ROWS} de ${selectedItems.length} filas]`
        : '';

    sections.push(
      `[${subsetLabel} (${sliced.length} de ${selectedItems.length} filas; total PDF=${pigganAnimals.length})]\n${animalHeader}\n${animalLines.join('\n')}${truncatedNotice}`
    );
    scopeNote = `${scopeNote} + ${sliced.length} filas de detalle animal (${subsetLabel.toLowerCase()})`;
  }

  return {
    contextText: sections.join('\n\n'),
    includedAnimalRows,
    scopeNote,
  };
}
