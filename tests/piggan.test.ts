import { describe, it, expect } from 'vitest';
import {
  normalizeDni,
  normalizeIdentifier,
  normalizeName,
  computePigganPdfStats,
  computePigganComparison,
} from '../src/utils/pigganComparison';
import {
  detectPigganPdfSpecies,
  detectExtractedRecordsSpeciesMismatch,
  computePigganDiff,
  compactPigganDiffForStorage,
} from '../src/utils/pigganDiff';
import type { Animal, Association, Owner, PigganAnimalRecord, Stallion } from '../src/types/marisma';

function makePiggan(overrides: Partial<PigganAnimalRecord>): PigganAnimalRecord {
  return {
    id: overrides.id || 'pg-1',
    especie: overrides.especie || 'EQUINO',
    numeroFila: overrides.numeroFila || 1,
    paginaPdf: overrides.paginaPdf || 1,
    identificadorPrincipal: overrides.identificadorPrincipal || '724019010000001',
    identificadorSecundario: overrides.identificadorSecundario || '',
    nombre: overrides.nombre || 'LUCERA',
    propietarioDniCif: overrides.propietarioDniCif || '75530038Q',
    propietarioNombre: overrides.propietarioNombre || 'MANUEL BARRERA CANTONERO',
    ...overrides,
  };
}

function makeAnimal(overrides: Partial<Animal>): Animal {
  return {
    id: overrides.id || 'an-1',
    tipo: overrides.tipo || 'EQUINO',
    campana: overrides.campana || '2025-2026',
    plazaNumero: overrides.plazaNumero || 'HI001',
    propietario: overrides.propietario || 'MANUEL BARRERA CANTONERO',
    finca: 'HINOJOS',
    identificacion1: overrides.identificacion1 || '724019010000001',
    identificacion2: overrides.identificacion2 || '',
    nombreAnimal: overrides.nombreAnimal || 'LUCERA',
    sexo: overrides.sexo || 'H',
    fechaNacimiento: overrides.fechaNacimiento || '01/05/2020',
    capa: overrides.capa || 'CASTAÑO',
    estadoPresencia: overrides.estadoPresencia || 'DENTRO',
    documentos: [],
    anotaciones: [],
    creadoEn: '2026-01-01',
    actualizadoEn: '2026-01-01',
    ...overrides,
  };
}

describe('helpers de normalización PIGGAN', () => {
  it('normaliza DNI, identificadores y nombres eliminando tildes y signos', () => {
    expect(normalizeDni(' 75.530.038-q ')).toBe('75530038Q');
    expect(normalizeIdentifier('724 019-0100 0001')).toBe('72401901000001');
    expect(normalizeName('  José,  García-Pérez. ')).toBe('JOSE GARCIA-PEREZ');
  });
});

describe('computePigganPdfStats', () => {
  it('calcula métricas específicas de EQUINO', () => {
    const records = [
      makePiggan({
        id: '1',
        sexo: 'H',
        estadoActual: 'LOCALIZADO',
        capa: 'Castaño',
        morfotipo: 'MARISMEÑO',
        propietarioDniCif: '75530038Q',
      }),
      makePiggan({
        id: '2',
        sexo: 'M',
        estadoActual: 'SUPUESTAMENTE LOCALIZADO',
        capa: 'Tordo',
        morfotipo: 'MARISMEÑO',
        propietarioDniCif: '12345678Z',
        propietarioNombre: 'ANA LOPEZ',
      }),
    ];

    const stats = computePigganPdfStats('EQUINO', records);
    expect(stats.total).toBe(2);
    expect(stats.hembras).toBe(1);
    expect(stats.machos).toBe(1);
    expect(stats.localizados).toBe(1);
    expect(stats.supuestamenteLocalizados).toBe(1);
    expect(stats.uniqueOwners).toBe(2);
    expect(stats.morfotipos[0]).toMatchObject({ label: 'MARISMEÑO', count: 2 });
  });

  it('calcula métricas específicas de BOVINO', () => {
    const records = [
      makePiggan({
        id: 'b1',
        especie: 'BOVINO',
        identificadorPrincipal: 'ES012345678901',
        vacunadoLenguaAzul: true,
        explotacionNacimiento: 'ES210400000514',
        bajaAnimal: 'MUERTE',
      }),
      makePiggan({
        id: 'b2',
        especie: 'BOVINO',
        identificadorPrincipal: 'ES012345678902',
        vacunadoLenguaAzul: false,
        explotacionNacimiento: 'ES999999999999',
      }),
    ];

    const stats = computePigganPdfStats('BOVINO', records, 'ES210400000514');
    expect(stats.vacunadosLenguaAzul).toBe(1);
    expect(stats.sinLenguaAzul).toBe(1);
    expect(stats.nacidosEnExplotacion).toBe(1);
    expect(stats.incorporadosExternos).toBe(1);
    expect(stats.conBajaMarcada).toBe(1);
  });
});

describe('computePigganComparison', () => {
  const owners: Owner[] = [
    {
      id: 'o1',
      campana: '2025-2026',
      nombreCompleto: 'MANUEL BARRERA CANTONERO',
      dniCif: '75530038Q',
      telefono: '',
      email: '',
      direccion: '',
      municipio: 'HINOJOS',
    },
    {
      id: 'o2',
      campana: '2025-2026',
      nombreCompleto: 'JUAN PEREZ',
      dniCif: '12345678Z',
      telefono: '',
      email: '',
      direccion: '',
      municipio: 'HINOJOS',
    },
  ];
  const associations: Association[] = [];

  it('clasifica coincidentes, distinto titular, solo PIGGAN, solo Marisma e ignora vacantes', () => {
    const appAnimals: Animal[] = [
      makeAnimal({ id: 'a1', plazaNumero: 'HI001', identificacion1: '724019010000001', propietario: 'MANUEL BARRERA CANTONERO' }),
      makeAnimal({ id: 'a2', plazaNumero: 'HI002', identificacion1: '724019010000002', propietario: 'JUAN PEREZ' }),
      makeAnimal({ id: 'a3', plazaNumero: 'HI003', identificacion1: '', identificacion2: 'UELN-333', propietario: 'MANUEL BARRERA CANTONERO' }),
      makeAnimal({ id: 'a4', plazaNumero: 'HI004', identificacion1: '724019010000004', propietario: 'MANUEL BARRERA CANTONERO', estadoPresencia: 'FUERA' }),
      makeAnimal({ id: 'a5', plazaNumero: 'HI005', identificacion1: '724019010000005', propietario: 'MANUEL BARRERA CANTONERO', esPlazaVacante: true, estadoPresencia: 'PLAZA_VACANTE' }),
      makeAnimal({ id: 'a6', plazaNumero: 'HI006', identificacion1: '724019010000006', propietario: 'JUAN PEREZ' }),
    ];

    const pigganAnimals: PigganAnimalRecord[] = [
      makePiggan({ id: 'p1', identificadorPrincipal: '724019010000001', propietarioDniCif: '75530038Q' }), // COINCIDENTE_EXACTO
      makePiggan({ id: 'p2', identificadorPrincipal: '724019010000002', propietarioDniCif: '75530038Q' }), // DISTINTO_TITULAR
      makePiggan({ id: 'p3', identificadorPrincipal: '', identificadorSecundario: 'UELN-333', propietarioDniCif: '75530038Q' }), // COINCIDENTE_EXACTO por ID2
      makePiggan({ id: 'p4', identificadorPrincipal: '724019010000999', propietarioDniCif: 'X1234567L', propietarioNombre: 'EXTERNO SIN PLAZA' }), // SOLO_PIGGAN
    ];

    const result = computePigganComparison({
      especie: 'EQUINO',
      pigganAnimals,
      appAnimals,
      appOwners: owners,
      appStallions: [],
      appAssociations: associations,
      options: {
        campana: '2025-2026',
        soloDentro: true,
        incluirSementales: false,
        incluirRastras: false,
      },
    });

    expect(result.summary.coincidentesExactos).toBe(2);
    expect(result.summary.distintoTitular).toBe(1);
    expect(result.summary.soloPiggan).toBe(1);
    expect(result.summary.soloMarisma).toBe(1); // HI006 (HI004 FUERA y HI005 VACANTE excluidas)
    expect(result.summary.titularesSinPlaza).toBe(1);

    const extOwner = result.owners.find((o) => o.dniCif === 'X1234567L');
    expect(extOwner?.status).toBe('SIN_PLAZA_EN_MARISMA');
  });

  it('incluye sementales y rastras cuando se activan las opciones correspondientes', () => {
    const appAnimals: Animal[] = [
      makeAnimal({
        id: 'a1',
        identificacion1: '724019010000001',
        rastra: {
          id: 'r1',
          propietarioRastra: 'MANUEL BARRERA CANTONERO',
          rastrasChip: '724019010000111',
          ueln: '',
          nombre: 'POTRA',
          sexo: 'H',
          fechaNacimiento: '01/04/2025',
          capa: 'CASTAÑO',
        },
      }),
    ];
    const appStallions: Stallion[] = [
      {
        id: 's1',
        tipo: 'EQUINO',
        campana: '2025-2026',
        plazaNumero: 'SEM12',
        nombre: 'FEO',
        identificacionChip: '724019010000222',
        ueln: '',
        propietario: 'MANUEL BARRERA CANTONERO',
        fechaNacimiento: '01/01/2018',
        capa: 'CASTAÑO',
        estadoAprobacion: 'AUTORIZADO',
        estadoPresencia: 'DENTRO',
      },
    ];
    const pigganAnimals = [
      makePiggan({ id: 'p1', identificadorPrincipal: '724019010000001' }),
      makePiggan({ id: 'p2', identificadorPrincipal: '724019010000111' }),
      makePiggan({ id: 'p3', identificadorPrincipal: '724019010000222' }),
    ];

    const res = computePigganComparison({
      especie: 'EQUINO',
      pigganAnimals,
      appAnimals,
      appOwners: owners,
      appStallions,
      appAssociations: associations,
      options: { campana: '2025-2026', soloDentro: true, incluirSementales: true, incluirRastras: true },
    });

    expect(res.summary.totalMarisma).toBe(3);
    expect(res.summary.coincidentesExactos).toBe(3);
    expect(res.owners[0].status).toBe('CUADRADO');
  });
});

describe('detectPigganPdfSpecies y detectExtractedRecordsSpeciesMismatch', () => {
  it('detecta PDFs de EQUINO y BOVINO correctamente', () => {
    const equino = detectPigganPdfSpecies([
      'EQUINO > Listado T.S. Equina Morfotipo CABALLAR Reseña 724019010080788 724019010080789',
    ]);
    expect(equino.detected).toBe('EQUINO');
    expect(equino.hasReadableText).toBe(true);

    const bovino = detectPigganPdfSpecies([
      'DOCUMENTO DE IDENTIFICACIÓN BOVINA Ejemplar 1 para archivo Vacunado de lengua azul ES210400000514',
    ]);
    expect(bovino.detected).toBe('BOVINO');
    expect(bovino.hasReadableText).toBe(true);
  });

  it('indica texto insuficiente o ambiguo sin inventar especie', () => {
    expect(detectPigganPdfSpecies(['corto'])).toMatchObject({
      detected: null,
      hasReadableText: false,
    });
    expect(
      detectPigganPdfSpecies(['Documento administrativo general sin etiquetas ganaderas ni códigos claros de especie'])
    ).toMatchObject({
      detected: null,
      hasReadableText: true,
    });
  });

  it('alerta si los identificadores extraídos contradicen la especie elegida', () => {
    const crotales = [
      makePiggan({ identificadorPrincipal: 'ES012345678901' }),
      makePiggan({ identificadorPrincipal: 'ES012345678902' }),
    ];
    expect(detectExtractedRecordsSpeciesMismatch('EQUINO', crotales)).toContain('crotal bovino');
    expect(detectExtractedRecordsSpeciesMismatch('BOVINO', crotales)).toBeNull();

    const chips = [
      makePiggan({ identificadorPrincipal: '724019010000001' }),
      makePiggan({ identificadorPrincipal: '724019010000002' }),
    ];
    expect(detectExtractedRecordsSpeciesMismatch('BOVINO', chips)).toContain('microchip numérico');
    expect(detectExtractedRecordsSpeciesMismatch('EQUINO', chips)).toBeNull();
  });
});

describe('computePigganDiff y compactPigganDiffForStorage', () => {
  it('maneja la primera carga sin generar items', () => {
    const diff = computePigganDiff({
      especie: 'EQUINO',
      previousAnimals: [],
      nextAnimals: [makePiggan({ id: '1' }), makePiggan({ id: '2' })],
    });
    expect(diff.esPrimeraCarga).toBe(true);
    expect(diff.counts.altas).toBe(2);
    expect(diff.items).toEqual([]);
  });

  it('detecta altas, bajas, cambios de titular, otros cambios y ordena por prioridad', () => {
    const prev = [
      makePiggan({ id: '1', identificadorPrincipal: '724000000000001', propietarioDniCif: '75530038Q', capa: 'CASTAÑO' }),
      makePiggan({ id: '2', identificadorPrincipal: '724000000000002', propietarioDniCif: '75530038Q', capa: 'TORDO' }),
      makePiggan({ id: '3', identificadorPrincipal: '724000000000003', propietarioDniCif: '75530038Q', capa: 'NEGRO' }),
      makePiggan({ id: '4', identificadorPrincipal: '', identificadorSecundario: 'UELN-444', propietarioDniCif: '75530038Q', capa: 'BAYO' }),
    ];
    const next = [
      makePiggan({ id: '1b', identificadorPrincipal: '724000000000001', propietarioDniCif: '12345678Z', propietarioNombre: 'OTRO', capa: 'CASTAÑO' }), // CAMBIO_TITULAR
      makePiggan({ id: '2b', identificadorPrincipal: '724000000000002', propietarioDniCif: '75530038Q', capa: 'ALAZÁN' }), // OTRO_CAMBIO
      makePiggan({ id: '4b', identificadorPrincipal: '', identificadorSecundario: 'UELN-444', propietarioDniCif: '75530038Q', capa: 'BAYO' }), // sin cambios (ID2)
      makePiggan({ id: '5b', identificadorPrincipal: '724000000000005', propietarioDniCif: '75530038Q' }), // ALTA
    ];

    const diff = computePigganDiff({
      especie: 'EQUINO',
      previousAnimals: prev,
      nextAnimals: next,
    });

    expect(diff.esPrimeraCarga).toBe(false);
    expect(diff.counts).toEqual({
      altas: 1,
      bajas: 1,
      cambiosTitular: 1,
      otrosCambios: 1,
      sinCambios: 1,
    });
    expect(diff.items.map((i) => i.category)).toEqual([
      'CAMBIO_TITULAR',
      'ALTA',
      'BAJA',
      'OTRO_CAMBIO',
    ]);

    const compacted = compactPigganDiffForStorage(diff, 2);
    expect(compacted.truncated).toBe(true);
    expect(compacted.items).toHaveLength(2);

    const uncompacted = compactPigganDiffForStorage(diff, 10);
    expect(uncompacted.truncated).toBe(false);
    expect(uncompacted.items).toHaveLength(4);
  });
});
