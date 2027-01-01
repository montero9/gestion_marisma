import { describe, it, expect } from 'vitest';
import {
  buildConsultaPrintSubject,
  buildConsultaPrintFilters,
  buildConsultaPrintTitle,
} from '../src/utils/entradaConsultaPrint';
import type { EntradaPersona, Owner } from '../src/types/marisma';

function makeOwner(overrides: Partial<Owner> = {}): Owner {
  return {
    id: 'own-1',
    nombreCompleto: 'Manuel Barrera García',
    dniCif: '12345678A',
    telefono: '600123456',
    email: 'manuel@example.com',
    direccion: 'Calle Real 1',
    municipio: 'Hinojos',
    codigoRega: 'ES210400000001',
    asociacion: 'Asociación Ganado Marismeño',
    ...overrides,
  };
}

function makePersona(overrides: Partial<EntradaPersona> = {}): EntradaPersona {
  return {
    id: overrides.id || 'per-1',
    remesaId: 'rem-1',
    diaSemana: 'SABADO',
    fecha: '2026-10-24',
    esTitular: true,
    nombreApellidos: 'Manuel Barrera García',
    faena: 'REPASAR',
    finca: 'MARISMA DE HINOJOS',
    ordenFila: 1,
    ...overrides,
  };
}

describe('buildConsultaPrintSubject', () => {
  it('usa todos los datos del ganadero seleccionado', () => {
    const subject = buildConsultaPrintSubject(makeOwner(), '', [
      makePersona({ dni: '99999999Z', telefono: '699999999' }),
    ]);

    expect(subject).toEqual({
      nombre: 'Manuel Barrera García',
      dni: '12345678A',
      telefono: '600123456',
      codigoRega: 'ES210400000001',
      asociacion: 'Asociación Ganado Marismeño',
      esBusquedaLibreMultiple: false,
      personasCoincidentes: ['Manuel Barrera García'],
    });
  });

  it('completa DNI y teléfono desde las entradas si faltan en el ganadero seleccionado', () => {
    const owner = makeOwner({ dniCif: '', telefono: '', codigoRega: '', asociacion: '' });
    const subject = buildConsultaPrintSubject(owner, '', [
      makePersona({ dni: ' ', telefono: '' }),
      makePersona({ id: 'per-2', dni: '87654321B', telefono: '611222333' }),
    ]);

    expect(subject).toEqual({
      nombre: 'Manuel Barrera García',
      dni: '87654321B',
      telefono: '611222333',
      codigoRega: '',
      asociacion: '',
      esBusquedaLibreMultiple: false,
      personasCoincidentes: ['Manuel Barrera García'],
    });
  });

  it('resuelve una única persona en búsqueda libre sin duplicar por mayúsculas', () => {
    const subject = buildConsultaPrintSubject(null, 'barrera', [
      makePersona({ id: 'p1', nombreApellidos: 'Juan Barrera López', dni: '', telefono: '622000111' }),
      makePersona({ id: 'p2', nombreApellidos: 'JUAN BARRERA LÓPEZ', dni: '11223344C', telefono: '' }),
    ]);

    expect(subject).toEqual({
      nombre: 'Juan Barrera López',
      dni: '11223344C',
      telefono: '622000111',
      codigoRega: '',
      asociacion: '',
      esBusquedaLibreMultiple: false,
      personasCoincidentes: ['Juan Barrera López'],
    });
  });

  it('marca búsqueda múltiple y deduplica nombres en búsqueda libre con varias personas', () => {
    const subject = buildConsultaPrintSubject(null, 'Barrera', [
      makePersona({ id: 'p1', nombreApellidos: 'Juan Barrera López', dni: '11111111A' }),
      makePersona({ id: 'p2', nombreApellidos: 'Ana Barrera Ruiz', dni: '22222222B' }),
      makePersona({ id: 'p3', nombreApellidos: 'juan barrera lópez', dni: '11111111A' }),
    ]);

    expect(subject).toEqual({
      nombre: 'Barrera',
      dni: '',
      telefono: '',
      codigoRega: '',
      asociacion: '',
      esBusquedaLibreMultiple: true,
      personasCoincidentes: ['Juan Barrera López', 'Ana Barrera Ruiz'],
    });
  });
});

describe('buildConsultaPrintFilters', () => {
  it('formatea ambos límites de fecha, faena, rol y alcance con borradores', () => {
    const filters = buildConsultaPrintFilters({
      fechaDesde: '2026-10-01',
      fechaHasta: '2026-10-31',
      filtroFaena: 'RECOGER_SOLTAR',
      filtroRol: 'TITULAR',
      incluirBorradores: true,
      activeCampaign: '2026-2027',
    });

    expect(filters).toEqual({
      periodoTexto: 'Del 01/10/2026 al 31/10/2026',
      faenaTexto: 'Recoger y Soltar',
      rolTexto: 'Solo Titular (Conductor)',
      alcanceTexto: 'Solicitudes enviadas y borradores',
    });
  });

  it('formatea solo fechaDesde, solo fechaHasta y toda la campaña', () => {
    expect(
      buildConsultaPrintFilters({
        fechaDesde: '2026-09-15',
        fechaHasta: '',
        filtroFaena: 'SOLTAR',
        filtroRol: 'ACOMPANANTE',
        incluirBorradores: false,
        activeCampaign: '2026-2027',
      })
    ).toEqual({
      periodoTexto: 'Desde el 15/09/2026',
      faenaTexto: 'Solo Sueltas',
      rolTexto: 'Solo Acompañante',
      alcanceTexto: 'Solo solicitudes enviadas',
    });

    expect(
      buildConsultaPrintFilters({
        fechaDesde: '',
        fechaHasta: '2026-11-30',
        filtroFaena: 'RECOGER',
        filtroRol: 'TODOS',
        incluirBorradores: false,
        activeCampaign: '2026-2027',
      }).periodoTexto
    ).toBe('Hasta el 30/11/2026');

    expect(
      buildConsultaPrintFilters({
        fechaDesde: '',
        fechaHasta: '',
        filtroFaena: 'TODAS',
        filtroRol: 'TODOS',
        incluirBorradores: false,
        activeCampaign: '2026-2027',
      })
    ).toEqual({
      periodoTexto: 'Toda la campaña (2026-2027)',
      faenaTexto: 'Todas las faenas',
      rolTexto: 'Titular o Acompañante',
      alcanceTexto: 'Solo solicitudes enviadas',
    });
  });
});

describe('buildConsultaPrintTitle', () => {
  it('incluye nombre del ganadero y campaña y limpia caracteres inválidos de nombre de archivo', () => {
    const subject = buildConsultaPrintSubject(
      makeOwner({ nombreCompleto: 'José / María: *López? "S.L." <>|' }),
      '',
      []
    );
    expect(buildConsultaPrintTitle(subject, '2026/2027')).toBe(
      'Informe Entradas - José María López S.L. (2026-2027)'
    );
  });

  it('usa título genérico cuando no hay nombre especificado', () => {
    const subject = buildConsultaPrintSubject(null, '   ', []);
    expect(buildConsultaPrintTitle(subject, '2026-2027')).toBe(
      'Informe Entradas Marisma (2026-2027)'
    );
  });
});
