import { describe, it, expect } from 'vitest';
import { normalizeOwnerName, validateDniNieCif } from '../src/utils/dniValidator';

describe('normalizeOwnerName', () => {
  it('elimina tildes, recorta espacios y convierte a mayúsculas', () => {
    expect(normalizeOwnerName('  José María Peña  ')).toBe('JOSE MARIA PENA');
    expect(normalizeOwnerName('Ángel Núñez')).toBe('ANGEL NUNEZ');
  });

  it('soporta cadenas vacías', () => {
    expect(normalizeOwnerName('')).toBe('');
    expect(normalizeOwnerName('   ')).toBe('');
  });
});

describe('validateDniNieCif', () => {
  it('acepta DNI válidos incluso en minúsculas, con espacios o guiones', () => {
    expect(validateDniNieCif('12345678-z')).toEqual({ isValid: true });
    expect(validateDniNieCif(' 75530038 Q ')).toEqual({ isValid: true });
    expect(validateDniNieCif('00000000T')).toEqual({ isValid: true });
  });

  it('detecta DNI con letra incorrecta y devuelve la letra oficial esperada', () => {
    const result = validateDniNieCif('12345678A');
    expect(result.isValid).toBe(false);
    expect(result.expectedLetter).toBe('Z');
    expect(result.message).toContain('"Z"');
  });

  it('detecta DNI de 8 dígitos sin letra y sugiere la letra correcta', () => {
    const result = validateDniNieCif('75530038');
    expect(result.isValid).toBe(false);
    expect(result.expectedLetter).toBe('Q');
    expect(result.message).toContain('Falta la letra del DNI');
  });

  it('valida NIE con prefijos X, Y y Z', () => {
    expect(validateDniNieCif('X1234567L')).toEqual({ isValid: true });
    expect(validateDniNieCif('Y1234567X')).toEqual({ isValid: true });
    expect(validateDniNieCif('Z1234567R')).toEqual({ isValid: true });
  });

  it('rechaza NIE con letra errónea o sin letra', () => {
    const badLetter = validateDniNieCif('X1234567A');
    expect(badLetter.isValid).toBe(false);
    expect(badLetter.expectedLetter).toBe('L');

    const missingLetter = validateDniNieCif('Y1234567');
    expect(missingLetter.isValid).toBe(false);
    expect(missingLetter.expectedLetter).toBe('X');
  });

  it('valida CIF para los tres grupos de control (solo letra, solo dígito y mixto)', () => {
    // Solo letra (P, Q, S, R, W)
    expect(validateDniNieCif('P1234567D')).toEqual({ isValid: true });
    expect(validateDniNieCif('Q1234567D')).toEqual({ isValid: true });
    const badLetterCif = validateDniNieCif('P12345674');
    expect(badLetterCif.isValid).toBe(false);
    expect(badLetterCif.expectedLetter).toBe('D');

    // Solo número (A, B, E, H)
    expect(validateDniNieCif('B12345674')).toEqual({ isValid: true });
    expect(validateDniNieCif('A12345674')).toEqual({ isValid: true });
    const badNumCif = validateDniNieCif('B1234567D');
    expect(badNumCif.isValid).toBe(false);
    expect(badNumCif.expectedLetter).toBe('4');

    // Mixto (resto, ej. G, J)
    expect(validateDniNieCif('G12345674')).toEqual({ isValid: true });
    expect(validateDniNieCif('G1234567D')).toEqual({ isValid: true });
    const badMixedCif = validateDniNieCif('G12345679');
    expect(badMixedCif.isValid).toBe(false);
    expect(badMixedCif.expectedLetter).toBe('4 o D');
  });

  it('rechaza valores vacíos o con formato inválido', () => {
    expect(validateDniNieCif('').isValid).toBe(false);
    expect(validateDniNieCif('   ').isValid).toBe(false);
    expect(validateDniNieCif('ABC123').isValid).toBe(false);
    expect(validateDniNieCif('12345').isValid).toBe(false);
  });
});
