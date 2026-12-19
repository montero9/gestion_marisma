import {
  Animal,
  AnimalType,
  Association,
  Owner,
  PigganAnimalRecord,
  Stallion,
} from '../types/marisma';

export type MatchCategory =
  | 'COINCIDENTE_EXACTO'
  | 'DISTINTO_TITULAR'
  | 'SOLO_PIGGAN'
  | 'SOLO_MARISMA';

export type OwnerComparisonStatus =
  | 'SIN_PLAZA_EN_MARISMA'
  | 'SIN_ANIMALES_EN_PIGGAN'
  | 'CON_DISCREPANCIAS'
  | 'CUADRADO';

export interface MarismaComparableUnit {
  id: string;
  fuente: 'PLAZA' | 'SEMENTAL' | 'RASTRA';
  tipo: AnimalType;
  plazaNumero: string;
  identificacion1: string;
  identificacion2: string;
  nombre: string;
  propietarioNombre: string;
  propietarioDniCif: string;
  asociacion?: string;
  estadoPresencia?: string;
  sexo?: string;
  fechaNacimiento?: string;
  capa?: string;
}

export interface PigganMatchedItem {
  category: MatchCategory;
  piggan?: PigganAnimalRecord;
  marisma?: MarismaComparableUnit;
  matchedBy?: 'IDENTIFICADOR_PRINCIPAL' | 'IDENTIFICADOR_SECUNDARIO';
  ownerKey: string;
  ownerDisplayName: string;
  ownerDniCif: string;
}

export interface PigganOwnerComparison {
  ownerKey: string;
  dniCif: string;
  nombreDisplay: string;
  nombrePiggan?: string;
  nombreMarisma?: string;
  asociacion?: string;
  esEntidadAsociacion: boolean;
  hasPlazaInMarisma: boolean;
  totalPiggan: number;
  totalMarisma: number;
  coincidentesExactos: number;
  distintoTitular: number;
  soloPiggan: number;
  soloMarisma: number;
  status: OwnerComparisonStatus;
  items: PigganMatchedItem[];
}

export interface PigganComparisonOptions {
  campana: string;
  soloDentro: boolean;
  incluirSementales: boolean;
  incluirRastras: boolean;
}

export interface PigganComparisonResult {
  summary: {
    totalPiggan: number;
    totalMarisma: number;
    coincidentesExactos: number;
    distintoTitular: number;
    soloPiggan: number;
    soloMarisma: number;
    titularesEnPiggan: number;
    titularesConPlazaMarisma: number;
    titularesSinPlaza: number;
    titularesSinAnimalesPiggan: number;
    porcentajeCoincidencia: number;
  };
  items: PigganMatchedItem[];
  owners: PigganOwnerComparison[];
}

export interface CountBucket {
  label: string;
  count: number;
  percentage: number;
}

export interface PigganPdfStats {
  total: number;
  hembras: number;
  machos: number;
  sexoSinEspecificar: number;
  uniqueOwners: number;
  withChipOrCrotal: number;
  withoutPrimaryId: number;
  withWarnings: number;
  // Equino específicos
  localizados: number;
  supuestamenteLocalizados: number;
  otrosEstados: number;
  morfotipos: CountBucket[];
  capas: CountBucket[];
  origenes: CountBucket[];
  // Bovino específicos
  vacunadosLenguaAzul: number;
  sinLenguaAzul: number;
  conBajaMarcada: number;
  nacidosEnExplotacion: number;
  incorporadosExternos: number;
  aniosIncorporacion: CountBucket[];
  // Comunes
  tramosEdad: CountBucket[];
  topPropietarios: Array<{
    dniCif: string;
    nombre: string;
    count: number;
    percentage: number;
  }>;
}

export function normalizeDni(val?: string | null): string {
  return String(val || '')
    .trim()
    .toUpperCase()
    .replace(/[\s.-]+/g, '');
}

export function normalizeIdentifier(val?: string | null): string {
  return String(val || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

export function normalizeName(val?: string | null): string {
  return String(val || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseYearFromDate(raw?: string): number | null {
  if (!raw) return null;
  const s = raw.trim();
  const match4 = s.match(/\b(19\d{2}|20\d{2})\b/);
  if (match4) return parseInt(match4[1], 10);
  const matchShort = s.match(/^\d{1,2}\/\d{1,2}\/(\d{2})$/);
  if (matchShort) {
    const yy = parseInt(matchShort[1], 10);
    return yy >= 50 ? 1900 + yy : 2000 + yy;
  }
  return null;
}

function toSortedBuckets(map: Map<string, number>, total: number, limit = 12): CountBucket[] {
  const safeTotal = total || 1;
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, count]) => ({
      label,
      count,
      percentage: Math.round((count / safeTotal) * 1000) / 10,
    }));
}

/**
 * Calcula estadísticas detalladas exclusivamente a partir de los registros extraídos del PDF PIGGAN.
 */
export function computePigganPdfStats(
  especie: AnimalType,
  records: PigganAnimalRecord[],
  explotacionCodigo?: string
): PigganPdfStats {
  const total = records.length;
  let hembras = 0;
  let machos = 0;
  let sexoSinEspecificar = 0;
  let withChipOrCrotal = 0;
  let withoutPrimaryId = 0;
  let withWarnings = 0;

  let localizados = 0;
  let supuestamenteLocalizados = 0;
  let otrosEstados = 0;

  let vacunadosLenguaAzul = 0;
  let sinLenguaAzul = 0;
  let conBajaMarcada = 0;
  let nacidosEnExplotacion = 0;
  let incorporadosExternos = 0;

  const morfotipoMap = new Map<string, number>();
  const capaMap = new Map<string, number>();
  const origenMap = new Map<string, number>();
  const incorpYearMap = new Map<string, number>();
  const ageMap = new Map<string, number>();
  const ownerMap = new Map<string, { dniCif: string; nombre: string; count: number }>();

  const refYear = new Date().getFullYear();
  const normExplot = normalizeIdentifier(explotacionCodigo || 'ES210400000514');

  for (const r of records) {
    if (r.sexo === 'H') hembras++;
    else if (r.sexo === 'M') machos++;
    else sexoSinEspecificar++;

    if (normalizeIdentifier(r.identificadorPrincipal)) withChipOrCrotal++;
    else withoutPrimaryId++;

    if (r.alertas && r.alertas.length > 0) withWarnings++;

    // Propietario
    const dni = normalizeDni(r.propietarioDniCif);
    const nom = (r.propietarioNombre || '').trim();
    const oKey = dni || normalizeName(nom) || 'SIN_PROPIETARIO';
    const existingOwner = ownerMap.get(oKey);
    if (existingOwner) {
      existingOwner.count++;
      if (nom.length > existingOwner.nombre.length) {
        existingOwner.nombre = nom;
      }
    } else {
      ownerMap.set(oKey, {
        dniCif: dni,
        nombre: nom || dni || 'Sin identificar',
        count: 1,
      });
    }

    // Edad
    const birthYear = parseYearFromDate(r.fechaNacimiento);
    let ageBucket = 'Sin fecha';
    if (birthYear && birthYear >= 1985 && birthYear <= refYear + 1) {
      const age = Math.max(0, refYear - birthYear);
      if (age < 1) ageBucket = '< 1 año (Cría/Añojo)';
      else if (age <= 3) ageBucket = '1 a 3 años (Joven)';
      else if (age <= 7) ageBucket = '4 a 7 años (Adulto joven)';
      else if (age <= 12) ageBucket = '8 a 12 años (Maduro)';
      else ageBucket = '> 12 años (Veterano)';
    }
    ageMap.set(ageBucket, (ageMap.get(ageBucket) || 0) + 1);

    if (especie === 'EQUINO') {
      const est = (r.estadoActual || '').toUpperCase();
      if (est === 'LOCALIZADO') localizados++;
      else if (est.includes('SUPUESTAMENTE')) supuestamenteLocalizados++;
      else if (est) otrosEstados++;

      const morf = (r.morfotipo || 'SIN ESPECIFICAR').trim().toUpperCase();
      morfotipoMap.set(morf, (morfotipoMap.get(morf) || 0) + 1);

      const capa = (r.capa || 'SIN ESPECIFICAR').trim().toUpperCase();
      capaMap.set(capa, (capaMap.get(capa) || 0) + 1);

      const orig = (r.origen || 'SIN ESPECIFICAR').trim();
      origenMap.set(orig, (origenMap.get(orig) || 0) + 1);
    } else {
      if (r.vacunadoLenguaAzul) vacunadosLenguaAzul++;
      else sinLenguaAzul++;

      if (r.bajaAnimal && r.bajaAnimal.trim() !== '') conBajaMarcada++;

      const expNac = normalizeIdentifier(r.explotacionNacimiento);
      if (expNac && (expNac === normExplot || expNac.includes('0400000514'))) {
        nacidosEnExplotacion++;
      } else if (expNac) {
        incorporadosExternos++;
      }

      const incYear = parseYearFromDate(r.fechaEntradaExplotacion);
      const incLabel = incYear ? String(incYear) : 'Sin fecha';
      incorpYearMap.set(incLabel, (incorpYearMap.get(incLabel) || 0) + 1);
    }
  }

  const safeTotal = total || 1;
  const topPropietarios = Array.from(ownerMap.values())
    .sort((a, b) => b.count - a.count)
    .map((o) => ({
      ...o,
      percentage: Math.round((o.count / safeTotal) * 1000) / 10,
    }));

  return {
    total,
    hembras,
    machos,
    sexoSinEspecificar,
    uniqueOwners: ownerMap.size,
    withChipOrCrotal,
    withoutPrimaryId,
    withWarnings,
    localizados,
    supuestamenteLocalizados,
    otrosEstados,
    morfotipos: toSortedBuckets(morfotipoMap, total, 12),
    capas: toSortedBuckets(capaMap, total, 14),
    origenes: toSortedBuckets(origenMap, total, 10),
    vacunadosLenguaAzul,
    sinLenguaAzul,
    conBajaMarcada,
    nacidosEnExplotacion,
    incorporadosExternos,
    aniosIncorporacion: Array.from(incorpYearMap.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 12)
      .map(([label, count]) => ({
        label,
        count,
        percentage: Math.round((count / safeTotal) * 1000) / 10,
      })),
    tramosEdad: toSortedBuckets(ageMap, total, 8),
    topPropietarios,
  };
}

/**
 * Motor comparativo jerárquico entre PIGGAN y el censo de Gestión Marisma 2.
 */
export function computePigganComparison(params: {
  especie: AnimalType;
  pigganAnimals: PigganAnimalRecord[];
  appAnimals: Animal[];
  appOwners: Owner[];
  appStallions: Stallion[];
  appAssociations: Association[];
  options: PigganComparisonOptions;
}): PigganComparisonResult {
  const {
    especie,
    pigganAnimals,
    appAnimals,
    appOwners,
    appStallions,
    appAssociations,
    options,
  } = params;

  // 1. Indexar propietarios de la campaña (fallback a todos si hace falta para DNI)
  const campaignOwners = appOwners.filter((o) => !o.campana || o.campana === options.campana);
  const ownerByName = new Map<string, Owner>();
  const ownerByDni = new Map<string, Owner>();

  for (const o of appOwners) {
    const nName = normalizeName(o.nombreCompleto);
    const nDni = normalizeDni(o.dniCif);
    if (nName && !ownerByName.has(nName)) ownerByName.set(nName, o);
    if (nDni && !ownerByDni.has(nDni)) ownerByDni.set(nDni, o);
  }
  for (const o of campaignOwners) {
    const nName = normalizeName(o.nombreCompleto);
    const nDni = normalizeDni(o.dniCif);
    if (nName) ownerByName.set(nName, o);
    if (nDni) ownerByDni.set(nDni, o);
  }

  const associationCifs = new Set(appAssociations.map((a) => normalizeDni(a.cif)).filter(Boolean));
  const associationNames = new Set(appAssociations.map((a) => normalizeName(a.nombre)).filter(Boolean));

  const resolveAppOwnerInfo = (propietarioStr: string) => {
    const cleanName = (propietarioStr || '').trim();
    const matchedOwner = ownerByName.get(normalizeName(cleanName));
    return {
      nombre: matchedOwner?.nombreCompleto || cleanName || 'SIN ASIGNAR',
      dniCif: normalizeDni(matchedOwner?.dniCif),
      asociacion: matchedOwner?.asociacion || undefined,
    };
  };

  // 2. Construir el conjunto comparable de Marisma
  const marismaUnits: MarismaComparableUnit[] = [];
  const filteredAnimals = appAnimals.filter((a) => {
    if (a.tipo !== especie || a.campana !== options.campana) return false;
    if (a.esPlazaVacante || a.estadoPresencia === 'PLAZA_VACANTE') return false;
    if (options.soloDentro && a.estadoPresencia !== 'DENTRO') return false;
    return true;
  });

  for (const a of filteredAnimals) {
    const ownerInfo = resolveAppOwnerInfo(a.propietario);
    marismaUnits.push({
      id: a.id,
      fuente: 'PLAZA',
      tipo: a.tipo,
      plazaNumero: a.plazaNumero,
      identificacion1: normalizeIdentifier(a.identificacion1),
      identificacion2: normalizeIdentifier(a.identificacion2),
      nombre: a.nombreAnimal || '',
      propietarioNombre: ownerInfo.nombre,
      propietarioDniCif: ownerInfo.dniCif,
      asociacion: ownerInfo.asociacion,
      estadoPresencia: a.estadoPresencia,
      sexo: a.sexo,
      fechaNacimiento: a.fechaNacimiento,
      capa: a.capa,
    });

    if (options.incluirRastras && a.rastra) {
      const rOwnerInfo = resolveAppOwnerInfo(a.rastra.propietarioRastra || a.propietario);
      marismaUnits.push({
        id: `${a.id}_rastra_${a.rastra.id}`,
        fuente: 'RASTRA',
        tipo: a.tipo,
        plazaNumero: `${a.plazaNumero} (${a.tipo === 'BOVINO' ? 'Cría' : 'Rastra'})`,
        identificacion1: normalizeIdentifier(a.rastra.rastrasChip),
        identificacion2: normalizeIdentifier(a.rastra.ueln),
        nombre: a.rastra.nombre || '',
        propietarioNombre: rOwnerInfo.nombre,
        propietarioDniCif: rOwnerInfo.dniCif,
        asociacion: rOwnerInfo.asociacion,
        estadoPresencia: a.estadoPresencia,
        sexo: a.rastra.sexo,
        fechaNacimiento: a.rastra.fechaNacimiento,
        capa: a.rastra.capa,
      });
    }
  }

  if (options.incluirSementales) {
    const filteredStallions = appStallions.filter((s) => {
      if (s.tipo !== especie || s.campana !== options.campana) return false;
      if (options.soloDentro && s.estadoPresencia !== 'DENTRO') return false;
      return true;
    });

    for (const s of filteredStallions) {
      const ownerInfo = resolveAppOwnerInfo(s.propietario);
      marismaUnits.push({
        id: `stallion_${s.id}`,
        fuente: 'SEMENTAL',
        tipo: s.tipo,
        plazaNumero: s.plazaNumero || 'SEMENTAL',
        identificacion1: normalizeIdentifier(s.identificacionChip),
        identificacion2: normalizeIdentifier(s.ueln),
        nombre: s.nombre || '',
        propietarioNombre: ownerInfo.nombre,
        propietarioDniCif: ownerInfo.dniCif,
        asociacion: ownerInfo.asociacion,
        estadoPresencia: s.estadoPresencia || 'DENTRO',
        sexo: 'M',
        fechaNacimiento: s.fechaNacimiento,
        capa: s.capa,
      });
    }
  }

  // 3. Indexar Marisma por identificador 1 e identificador 2
  const marismaById1 = new Map<string, MarismaComparableUnit[]>();
  const marismaById2 = new Map<string, MarismaComparableUnit[]>();

  for (const unit of marismaUnits) {
    if (unit.identificacion1) {
      const arr = marismaById1.get(unit.identificacion1) || [];
      arr.push(unit);
      marismaById1.set(unit.identificacion1, arr);
    }
    if (unit.identificacion2) {
      const arr = marismaById2.get(unit.identificacion2) || [];
      arr.push(unit);
      marismaById2.set(unit.identificacion2, arr);
    }
  }

  const matchedMarismaIds = new Set<string>();

  const ownersSame = (pg: PigganAnimalRecord, m: MarismaComparableUnit): boolean => {
    const pgDni = normalizeDni(pg.propietarioDniCif);
    const mDni = normalizeDni(m.propietarioDniCif);
    if (pgDni && mDni) {
      return pgDni === mDni;
    }
    const pgName = normalizeName(pg.propietarioNombre);
    const mName = normalizeName(m.propietarioNombre);
    if (!pgName || !mName) return false;
    return pgName === mName || mName.startsWith(pgName) || pgName.startsWith(mName);
  };

  const resolveOwnerKeyForPiggan = (pg: PigganAnimalRecord) => {
    const dni = normalizeDni(pg.propietarioDniCif);
    const knownOwner = dni ? ownerByDni.get(dni) : ownerByName.get(normalizeName(pg.propietarioNombre));
    const displayName = knownOwner?.nombreCompleto || pg.propietarioNombre || dni || 'SIN PROPIETARIO';
    const key = dni || (knownOwner ? normalizeName(knownOwner.nombreCompleto) : normalizeName(pg.propietarioNombre)) || 'SIN_PROPIETARIO';
    return { key, displayName, dniCif: dni || normalizeDni(knownOwner?.dniCif) };
  };

  const resolveOwnerKeyForMarisma = (m: MarismaComparableUnit) => {
    const dni = normalizeDni(m.propietarioDniCif);
    const key = dni || normalizeName(m.propietarioNombre) || 'SIN_PROPIETARIO';
    return { key, displayName: m.propietarioNombre || dni || 'SIN PROPIETARIO', dniCif: dni };
  };

  const items: PigganMatchedItem[] = [];

  // 4. Emparejar cada animal de PIGGAN contra Marisma
  for (const pg of pigganAnimals) {
    const id1 = normalizeIdentifier(pg.identificadorPrincipal);
    const id2 = normalizeIdentifier(pg.identificadorSecundario);

    let matchedUnit: MarismaComparableUnit | undefined;
    let matchedBy: 'IDENTIFICADOR_PRINCIPAL' | 'IDENTIFICADOR_SECUNDARIO' | undefined;

    if (id1 && marismaById1.has(id1)) {
      const candidates = marismaById1.get(id1)!.filter((u) => !matchedMarismaIds.has(u.id));
      if (candidates.length > 0) {
        matchedUnit = candidates.find((c) => ownersSame(pg, c)) || candidates[0];
        matchedBy = 'IDENTIFICADOR_PRINCIPAL';
      }
    }

    if (!matchedUnit && id2 && marismaById2.has(id2)) {
      const candidates = marismaById2.get(id2)!.filter((u) => !matchedMarismaIds.has(u.id));
      if (candidates.length > 0) {
        matchedUnit = candidates.find((c) => ownersSame(pg, c)) || candidates[0];
        matchedBy = 'IDENTIFICADOR_SECUNDARIO';
      }
    }

    if (matchedUnit) {
      matchedMarismaIds.add(matchedUnit.id);
      const isExactOwner = ownersSame(pg, matchedUnit);
      const ownerMeta = resolveOwnerKeyForPiggan(pg);
      items.push({
        category: isExactOwner ? 'COINCIDENTE_EXACTO' : 'DISTINTO_TITULAR',
        piggan: pg,
        marisma: matchedUnit,
        matchedBy,
        ownerKey: ownerMeta.key,
        ownerDisplayName: ownerMeta.displayName,
        ownerDniCif: ownerMeta.dniCif,
      });
    } else {
      const ownerMeta = resolveOwnerKeyForPiggan(pg);
      items.push({
        category: 'SOLO_PIGGAN',
        piggan: pg,
        ownerKey: ownerMeta.key,
        ownerDisplayName: ownerMeta.displayName,
        ownerDniCif: ownerMeta.dniCif,
      });
    }
  }

  // 5. Añadir los animales que están en Marisma pero NO aparecieron en PIGGAN
  for (const unit of marismaUnits) {
    if (matchedMarismaIds.has(unit.id)) continue;
    const ownerMeta = resolveOwnerKeyForMarisma(unit);
    items.push({
      category: 'SOLO_MARISMA',
      marisma: unit,
      ownerKey: ownerMeta.key,
      ownerDisplayName: ownerMeta.displayName,
      ownerDniCif: ownerMeta.dniCif,
    });
  }

  // 6. Construir mapa de titulares con al menos 1 plaza/animal en Marisma (para detectar titulares sin plaza)
  const marismaCountByOwnerKey = new Map<string, number>();
  for (const unit of marismaUnits) {
    const { key } = resolveOwnerKeyForMarisma(unit);
    marismaCountByOwnerKey.set(key, (marismaCountByOwnerKey.get(key) || 0) + 1);
  }

  // Agrupar comparativa por propietario
  const ownerGroups = new Map<string, PigganOwnerComparison>();

  const ensureOwnerGroup = (
    ownerKey: string,
    dniCif: string,
    displayName: string,
    pgName?: string,
    mName?: string,
    asoc?: string
  ) => {
    let grp = ownerGroups.get(ownerKey);
    if (!grp) {
      const isAsoc =
        (dniCif && associationCifs.has(dniCif)) ||
        associationNames.has(normalizeName(displayName)) ||
        normalizeName(displayName).includes('COOP');

      grp = {
        ownerKey,
        dniCif,
        nombreDisplay: displayName,
        nombrePiggan: pgName,
        nombreMarisma: mName,
        asociacion: asoc,
        esEntidadAsociacion: Boolean(isAsoc),
        hasPlazaInMarisma: (marismaCountByOwnerKey.get(ownerKey) || 0) > 0,
        totalPiggan: 0,
        totalMarisma: 0,
        coincidentesExactos: 0,
        distintoTitular: 0,
        soloPiggan: 0,
        soloMarisma: 0,
        status: 'CUADRADO',
        items: [],
      };
      ownerGroups.set(ownerKey, grp);
    } else {
      if (!grp.dniCif && dniCif) grp.dniCif = dniCif;
      if (!grp.nombrePiggan && pgName) grp.nombrePiggan = pgName;
      if (!grp.nombreMarisma && mName) grp.nombreMarisma = mName;
      if (mName && (!grp.nombreDisplay || grp.nombreDisplay.length < mName.length)) {
        grp.nombreDisplay = mName;
      }
      if (!grp.asociacion && asoc) grp.asociacion = asoc;
    }
    return grp;
  };

  for (const item of items) {
    if (item.category === 'COINCIDENTE_EXACTO') {
      const grp = ensureOwnerGroup(
        item.ownerKey,
        item.ownerDniCif || item.marisma?.propietarioDniCif || '',
        item.marisma?.propietarioNombre || item.ownerDisplayName,
        item.piggan?.propietarioNombre,
        item.marisma?.propietarioNombre,
        item.marisma?.asociacion
      );
      grp.totalPiggan++;
      grp.totalMarisma++;
      grp.coincidentesExactos++;
      grp.items.push(item);
    } else if (item.category === 'SOLO_PIGGAN') {
      const grp = ensureOwnerGroup(
        item.ownerKey,
        item.ownerDniCif,
        item.ownerDisplayName,
        item.piggan?.propietarioNombre
      );
      grp.totalPiggan++;
      grp.soloPiggan++;
      grp.items.push(item);
    } else if (item.category === 'SOLO_MARISMA') {
      const grp = ensureOwnerGroup(
        item.ownerKey,
        item.ownerDniCif,
        item.ownerDisplayName,
        undefined,
        item.marisma?.propietarioNombre,
        item.marisma?.asociacion
      );
      grp.totalMarisma++;
      grp.soloMarisma++;
      grp.items.push(item);
    } else if (item.category === 'DISTINTO_TITULAR') {
      // Registrar bajo el propietario en PIGGAN (como pendiente/distinto titular) y sumar al otro si hace falta
      const pgGrp = ensureOwnerGroup(
        item.ownerKey,
        item.ownerDniCif,
        item.ownerDisplayName,
        item.piggan?.propietarioNombre
      );
      pgGrp.totalPiggan++;
      pgGrp.distintoTitular++;
      pgGrp.items.push(item);

      if (item.marisma) {
        const mMeta = resolveOwnerKeyForMarisma(item.marisma);
        const mGrp = ensureOwnerGroup(
          mMeta.key,
          mMeta.dniCif,
          mMeta.displayName,
          undefined,
          item.marisma.propietarioNombre,
          item.marisma.asociacion
        );
        mGrp.totalMarisma++;
        mGrp.distintoTitular++;
        mGrp.items.push(item);
      }
    }
  }

  let titularesSinPlaza = 0;
  let titularesSinAnimalesPiggan = 0;
  let titularesEnPiggan = 0;
  let titularesConPlazaMarisma = 0;

  const ownersList = Array.from(ownerGroups.values()).map((grp) => {
    if (grp.totalPiggan > 0) titularesEnPiggan++;
    if (grp.totalMarisma > 0) titularesConPlazaMarisma++;

    let status: OwnerComparisonStatus = 'CUADRADO';
    if (grp.totalPiggan > 0 && grp.totalMarisma === 0 && !grp.hasPlazaInMarisma) {
      status = 'SIN_PLAZA_EN_MARISMA';
      titularesSinPlaza++;
    } else if (grp.totalMarisma > 0 && grp.totalPiggan === 0) {
      status = 'SIN_ANIMALES_EN_PIGGAN';
      titularesSinAnimalesPiggan++;
    } else if (grp.soloPiggan > 0 || grp.soloMarisma > 0 || grp.distintoTitular > 0) {
      status = 'CON_DISCREPANCIAS';
    }

    return { ...grp, status };
  });

  // Ordenar: primero titulares SIN_PLAZA_EN_MARISMA, luego CON_DISCREPANCIAS, luego SIN_ANIMALES_EN_PIGGAN, luego CUADRADO
  const statusWeight: Record<OwnerComparisonStatus, number> = {
    SIN_PLAZA_EN_MARISMA: 0,
    CON_DISCREPANCIAS: 1,
    SIN_ANIMALES_EN_PIGGAN: 2,
    CUADRADO: 3,
  };
  ownersList.sort((a, b) => {
    const sw = statusWeight[a.status] - statusWeight[b.status];
    if (sw !== 0) return sw;
    return (b.totalPiggan + b.totalMarisma) - (a.totalPiggan + a.totalMarisma);
  });

  const coincidentesExactos = items.filter((i) => i.category === 'COINCIDENTE_EXACTO').length;
  const distintoTitular = items.filter((i) => i.category === 'DISTINTO_TITULAR').length;
  const soloPiggan = items.filter((i) => i.category === 'SOLO_PIGGAN').length;
  const soloMarisma = items.filter((i) => i.category === 'SOLO_MARISMA').length;
  const baseDenom = Math.max(pigganAnimals.length, marismaUnits.length, 1);

  return {
    summary: {
      totalPiggan: pigganAnimals.length,
      totalMarisma: marismaUnits.length,
      coincidentesExactos,
      distintoTitular,
      soloPiggan,
      soloMarisma,
      titularesEnPiggan,
      titularesConPlazaMarisma,
      titularesSinPlaza,
      titularesSinAnimalesPiggan,
      porcentajeCoincidencia: Math.round((coincidentesExactos / baseDenom) * 1000) / 10,
    },
    items,
    owners: ownersList,
  };
}

/**
 * Descarga un CSV con UTF-8 BOM compatible con Microsoft Excel en español.
 */
export function downloadPigganCsv(filename: string, headers: string[], rows: Array<Array<string | number | boolean | undefined | null>>) {
  const escapeCell = (val: string | number | boolean | undefined | null): string => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[";\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvContent =
    '\uFEFF' +
    [
      headers.map(escapeCell).join(';'),
      ...rows.map((r) => r.map(escapeCell).join(';')),
    ].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
