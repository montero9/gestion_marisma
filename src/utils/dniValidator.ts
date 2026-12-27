export interface DniValidationResult {
  isValid: boolean;
  message?: string;
  expectedLetter?: string;
}

export function normalizeOwnerName(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

/**
 * Validación oficial de letra y formato de DNI, NIE y CIF español.
 */
export function validateDniNieCif(val: string): DniValidationResult {
  const clean = (val || '').trim().toUpperCase().replace(/[-\s]/g, '');
  if (!clean) return { isValid: false, message: 'DNI/CIF no puede estar vacío.' };

  const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';

  // 1. DNI Estándar Español (8 dígitos + 1 letra de control)
  const dniMatch = clean.match(/^([0-9]{8})([A-Z])$/);
  if (dniMatch) {
    const num = parseInt(dniMatch[1], 10);
    const expected = DNI_LETTERS.charAt(num % 23);
    const letter = dniMatch[2];
    if (letter !== expected) {
      return {
        isValid: false,
        expectedLetter: expected,
        message: `La letra "${letter}" no es válida para el DNI ${dniMatch[1]}. La letra oficial correcta es "${expected}".`,
      };
    }
    return { isValid: true };
  }

  // 2. NIE Español (X, Y o Z + 7 dígitos + 1 letra de control)
  const nieMatch = clean.match(/^([XYZ])([0-9]{7})([A-Z])$/);
  if (nieMatch) {
    const prefix = nieMatch[1];
    const prefixNum = prefix === 'X' ? '0' : prefix === 'Y' ? '1' : '2';
    const num = parseInt(prefixNum + nieMatch[2], 10);
    const expected = DNI_LETTERS.charAt(num % 23);
    const letter = nieMatch[3];
    if (letter !== expected) {
      return {
        isValid: false,
        expectedLetter: expected,
        message: `La letra "${letter}" no es válida para el NIE ${prefix}${nieMatch[2]}. La letra oficial correcta es "${expected}".`,
      };
    }
    return { isValid: true };
  }

  // 3. CIF Español (Sociedades, Entidades, Asociaciones: Letra + 7 dígitos + Control)
  const cifMatch = clean.match(/^([ABCDEFGHJNPQRSUVW])([0-9]{7})([0-9A-J])$/);
  if (cifMatch) {
    const firstLetter = cifMatch[1];
    const digits = cifMatch[2];
    const control = cifMatch[3];

    let evenSum = 0;
    let oddSum = 0;
    for (let i = 0; i < 7; i++) {
      const d = parseInt(digits[i], 10);
      if (i % 2 === 1) {
        evenSum += d;
      } else {
        const doubled = d * 2;
        oddSum += Math.floor(doubled / 10) + (doubled % 10);
      }
    }
    const total = evenSum + oddSum;
    const mod = total % 10;
    const controlDigit = mod === 0 ? 0 : 10 - mod;
    const controlLetter = 'JABCDEFGHI'[controlDigit];

    const onlyLetters = ['P', 'Q', 'S', 'R', 'W'];
    const onlyNumbers = ['A', 'B', 'E', 'H'];

    if (onlyLetters.includes(firstLetter)) {
      if (control !== controlLetter) {
        return {
          isValid: false,
          expectedLetter: controlLetter,
          message: `Carácter de control incorrecto para CIF. Se esperaba la letra "${controlLetter}".`,
        };
      }
    } else if (onlyNumbers.includes(firstLetter)) {
      if (control !== String(controlDigit)) {
        return {
          isValid: false,
          expectedLetter: String(controlDigit),
          message: `Dígito de control incorrecto para CIF. Se esperaba el número "${controlDigit}".`,
        };
      }
    } else {
      if (control !== String(controlDigit) && control !== controlLetter) {
        return {
          isValid: false,
          expectedLetter: `${controlDigit} o ${controlLetter}`,
          message: `Carácter de control incorrecto para CIF.`,
        };
      }
    }
    return { isValid: true };
  }

  // 4. Si ha introducido 8 números sin letra, calculamos la letra correspondiente
  if (/^[0-9]{8}$/.test(clean)) {
    const num = parseInt(clean, 10);
    const expected = DNI_LETTERS.charAt(num % 23);
    return {
      isValid: false,
      expectedLetter: expected,
      message: `Falta la letra del DNI. Para los números ${clean}, la letra oficial que le corresponde es la "${expected}".`,
    };
  }

  // 5. Si ha introducido NIE de 7 números sin letra
  if (/^[XYZ][0-9]{7}$/.test(clean)) {
    const prefix = clean.charAt(0);
    const prefixNum = prefix === 'X' ? '0' : prefix === 'Y' ? '1' : '2';
    const num = parseInt(prefixNum + clean.slice(1), 10);
    const expected = DNI_LETTERS.charAt(num % 23);
    return {
      isValid: false,
      expectedLetter: expected,
      message: `Falta la letra del NIE. La letra oficial correspondiente es "${expected}".`,
    };
  }

  return {
    isValid: false,
    message: 'Formato de DNI no válido. Debe constar de 8 números y su letra de control correcta.',
  };
}
