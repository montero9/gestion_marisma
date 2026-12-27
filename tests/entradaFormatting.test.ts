import { describe, it, expect } from 'vitest';
import {
  isMixedFaena,
  requiresAnimalsFaena,
  formatFaenaLabel,
  getPersonaAnimalesByFaena,
  formatFaenaXlsx,
  formatPlazasXlsx,
  formatChipsXlsx,
  countWrappedLines,
} from '../src/utils/entradaFormatting';
import type { EntradaAnimal, EntradaPersona } from '../src/types/marisma';

function makeAnimal(overrides: Partial<EntradaAnimal>): EntradaAnimal {
  return {
    id: overrides.id || 'ea-1',
    remesaId: 'rem-1',
    personaEntradaId: 'per-1',
    esManual: false,
    plazaNumero: overrides.plazaNumero || 'HI001',
    identificacionChip: overrides.identificacionChip || '724019010000001',
    faena: overrides.faena || 'SOLTAR',
    ...overrides,
  };
}

function makePersona(overrides: Partial<EntradaPersona>): EntradaPersona {
  return {
    id: 'per-1',
    remesaId: 'rem-1',
    diaSemana: 'SABADO',
    fecha: '2026-10-24',
    esTitular: overrides.esTitular ?? true,
    nombreApellidos: 'MANUEL BARRERA',
    faena: overrides.faena || 'REPASAR',
    finca: 'MARISMA DE HINOJOS',
    ordenFila: 1,
    animales: overrides.animales,
    ...overrides,
  };
}

describe('helpers de faena en Entradas', () => {
  it('identifica faenas mixtas, las que requieren animales y formatea etiquetas', () => {
    expect(isMixedFaena('RECOGER_SOLTAR')).toBe(true);
    expect(isMixedFaena(' recoger_soltar ')).toBe(true);
    expect(isMixedFaena('SOLTAR')).toBe(false);

    expect(requiresAnimalsFaena('SOLTAR')).toBe(true);
    expect(requiresAnimalsFaena('RECOGER')).toBe(true);
    expect(requiresAnimalsFaena('RECOGER_SOLTAR')).toBe(true);
    expect(requiresAnimalsFaena('REPASAR')).toBe(false);

    expect(formatFaenaLabel('RECOGER_SOLTAR')).toBe('RECOGER Y SOLTAR');
    expect(formatFaenaLabel('soltar')).toBe('SOLTAR');
  });

  it('agrupa correctamente animales por faena', () => {
    const a1 = makeAnimal({ id: '1', plazaNumero: 'HI001', faena: 'RECOGER' });
    const a2 = makeAnimal({ id: '2', plazaNumero: 'HI002', faena: 'SOLTAR' });

    expect(getPersonaAnimalesByFaena(makePersona({ faena: 'SOLTAR', animales: [a1, a2] }))).toEqual({
      recoger: [],
      soltar: [a1, a2],
    });
    expect(getPersonaAnimalesByFaena(makePersona({ faena: 'RECOGER', animales: [a1, a2] }))).toEqual({
      recoger: [a1, a2],
      soltar: [],
    });
    expect(getPersonaAnimalesByFaena(makePersona({ faena: 'RECOGER_SOLTAR', animales: [a1, a2] }))).toEqual({
      recoger: [a1],
      soltar: [a2],
    });
  });
});

describe('formateo XLSX de Entradas', () => {
  const rec1 = makeAnimal({ id: 'r1', plazaNumero: 'hi010', identificacionChip: '724000000000010', faena: 'RECOGER' });
  const sol1 = makeAnimal({ id: 's1', plazaNumero: 'hi020', identificacionChip: '724000000000020', faena: 'SOLTAR' });
  const sol2 = makeAnimal({ id: 's2', plazaNumero: 'hi021', identificacionChip: '724000000000021', faena: 'SOLTAR' });

  it('formatFaenaXlsx genera la etiqueta esperada según rol y animales', () => {
    expect(formatFaenaXlsx(makePersona({ esTitular: false, faena: 'SOLTAR' }))).toBe('ACOMPAÑANDO');
    expect(formatFaenaXlsx(makePersona({ faena: 'REPASAR' }))).toBe('REPASAR');
    expect(formatFaenaXlsx(makePersona({ faena: 'SOLTAR', animales: [sol1, sol2] }))).toBe('SOLTAR 2');
    expect(formatFaenaXlsx(makePersona({ faena: 'RECOGER_SOLTAR', animales: [rec1, sol1, sol2] }))).toBe(
      'RECOGER 1\nSOLTAR 2'
    );
    expect(formatFaenaXlsx(makePersona({ faena: 'RECOGER_SOLTAR', animales: [] }))).toBe('RECOGER Y SOLTAR');
  });

  it('formatPlazasXlsx y formatChipsXlsx agrupan líneas de recogida y suelta', () => {
    const mixed = makePersona({ faena: 'RECOGER_SOLTAR', animales: [rec1, sol1, sol2] });
    expect(formatPlazasXlsx(mixed)).toBe('HI010\nHI020 HI021');
    expect(formatChipsXlsx(mixed)).toBe('724000000000010\n724000000000020 724000000000021');

    expect(formatPlazasXlsx(makePersona({ esTitular: false, animales: [rec1] }))).toBe('');
    expect(formatChipsXlsx(makePersona({ esTitular: true, animales: [] }))).toBe('');
  });
});

describe('countWrappedLines', () => {
  it('cuenta líneas considerando vacío, ajuste por ancho y saltos explícitos', () => {
    expect(countWrappedLines('', 10)).toBe(1);
    expect(countWrappedLines('HOLA', 10)).toBe(1);
    expect(countWrappedLines('12345678901', 10)).toBe(2);
    expect(countWrappedLines('LINEA 1\n123456789012345', 10)).toBe(3);
  });
});
