import { describe, it, expect } from 'vitest';
import {
  parsePlazaCode,
  formatPlazaCode,
  getNextPlazaNumber,
  getNextStallionCode,
  toInputDate,
  fromInputDate,
} from '../src/constants/capas';

describe('parsePlazaCode y formatPlazaCode', () => {
  it('parsea correctamente códigos válidos con relleno mínimo de 3 dígitos', () => {
    expect(parsePlazaCode('HI042')).toEqual({ prefix: 'HI', num: 42, padLen: 3 });
    expect(parsePlazaCode(' hin007 ')).toEqual({ prefix: 'HIN', num: 7, padLen: 3 });
    expect(parsePlazaCode('HI1234')).toEqual({ prefix: 'HI', num: 1234, padLen: 4 });
  });

  it('devuelve null para códigos inválidos, vacíos o número 0', () => {
    expect(parsePlazaCode('HI000')).toBeNull();
    expect(parsePlazaCode('')).toBeNull();
    expect(parsePlazaCode(undefined)).toBeNull();
    expect(parsePlazaCode('SIN-NUMERO')).toBeNull();
  });

  it('formatea códigos manteniendo relleno y acotando el mínimo a 1', () => {
    expect(formatPlazaCode('hi', 7)).toBe('HI007');
    expect(formatPlazaCode('HI', 7, 4)).toBe('HI0007');
    expect(formatPlazaCode('HI', 0)).toBe('HI001');
  });
});

describe('getNextPlazaNumber', () => {
  it('devuelve el primer número correlativo cuando la lista está vacía', () => {
    expect(getNextPlazaNumber([], '2025-2026', 'HI')).toBe('HI001');
    expect(getNextPlazaNumber([], '2025-2026', 'HIN')).toBe('HIN001');
  });

  it('incrementa filtrando por campaña', () => {
    const animals = [
      { plazaNumero: 'HI005', campana: '2025-2026' },
      { plazaNumero: 'HI012', campana: '2025-2026' },
      { plazaNumero: 'HI099', campana: '2024-2025' },
    ];
    expect(getNextPlazaNumber(animals, '2025-2026', 'HI')).toBe('HI013');
    expect(getNextPlazaNumber(animals, '2024-2025', 'HI')).toBe('HI100');
  });

  it('reconoce prefijos legados BV al calcular el siguiente HIN', () => {
    const animals = [
      { plazaNumero: 'BV008', campana: '2025-2026' },
      { plazaNumero: 'HIN003', campana: '2025-2026' },
    ];
    expect(getNextPlazaNumber(animals, '2025-2026', 'HIN')).toBe('HIN009');
  });
});

describe('getNextStallionCode', () => {
  it('inicia en SEM01 / SEMB01 si no hay sementales previos', () => {
    expect(getNextStallionCode([], '2025-2026', 'SEM')).toBe('SEM01');
    expect(getNextStallionCode([], '2025-2026', 'SEMB')).toBe('SEMB01');
  });

  it('incrementa con relleno de 2 dígitos respetando la campaña y prefijo', () => {
    const stallions = [
      { plazaNumero: 'SEM14', campana: '2025-2026' },
      { plazaNumero: 'SEM99', campana: '2024-2025' },
      { plazaNumero: 'SEMB04', campana: '2025-2026' },
    ];
    expect(getNextStallionCode(stallions, '2025-2026', 'SEM')).toBe('SEM15');
    expect(getNextStallionCode(stallions, '2025-2026', 'SEMB')).toBe('SEMB05');
  });
});

describe('toInputDate y fromInputDate', () => {
  it('convierte fechas DD/MM/YYYY y DD/MM/YY a YYYY-MM-DD aplicando umbral 50', () => {
    expect(toInputDate('05/03/2026')).toBe('2026-03-05');
    expect(toInputDate('5/3/26')).toBe('2026-03-05');
    expect(toInputDate('12/08/98')).toBe('1998-08-12');
    expect(toInputDate('2026-03-05')).toBe('2026-03-05');
    expect(toInputDate('')).toBe('');
    expect(toInputDate('texto-invalido')).toBe('');
  });

  it('convierte YYYY-MM-DD al formato español DD/MM/AAAA', () => {
    expect(fromInputDate('2026-03-05')).toBe('05/03/2026');
    expect(fromInputDate('05/03/2026')).toBe('05/03/2026');
    expect(fromInputDate('')).toBe('');
  });
});
