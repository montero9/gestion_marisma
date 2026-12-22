import { EntradaAnimal, EntradaPersona } from '../types/marisma.js';

export const MIXED_FAENA = 'RECOGER_SOLTAR';

export function isMixedFaena(faena?: string | null): boolean {
  return (faena || '').trim().toUpperCase() === MIXED_FAENA;
}

export function requiresAnimalsFaena(faena?: string | null): boolean {
  const f = (faena || '').trim().toUpperCase();
  return f === 'SOLTAR' || f === 'RECOGER' || f === MIXED_FAENA;
}

export function formatFaenaLabel(faena?: string | null): string {
  const f = (faena || '').trim().toUpperCase();
  if (f === MIXED_FAENA) return 'RECOGER Y SOLTAR';
  return f;
}

export function getPersonaAnimalesByFaena(persona: EntradaPersona): {
  recoger: EntradaAnimal[];
  soltar: EntradaAnimal[];
} {
  const list = persona.animales || [];
  if (list.length === 0) {
    return { recoger: [], soltar: [] };
  }

  const baseFaena = (persona.faena || '').trim().toUpperCase();
  if (baseFaena === 'RECOGER') {
    return { recoger: list, soltar: [] };
  }
  if (baseFaena === 'SOLTAR') {
    return { recoger: [], soltar: list };
  }

  const recoger = list.filter((a) => (a.faena || '').trim().toUpperCase() === 'RECOGER');
  const soltar = list.filter((a) => (a.faena || '').trim().toUpperCase() !== 'RECOGER');
  return { recoger, soltar };
}

function formatGroupedAnimalValues(
  persona: EntradaPersona,
  getter: (a: EntradaAnimal) => string
): string {
  if (!persona.esTitular || !persona.animales || persona.animales.length === 0) {
    return '';
  }

  const { recoger, soltar } = getPersonaAnimalesByFaena(persona);
  const lines: string[] = [];

  if (recoger.length > 0) {
    const line = recoger.map(getter).filter(Boolean).join(' ');
    if (line) lines.push(line);
  }
  if (soltar.length > 0) {
    const line = soltar.map(getter).filter(Boolean).join(' ');
    if (line) lines.push(line);
  }

  return lines.join('\n');
}

export function formatFaenaXlsx(persona: EntradaPersona): string {
  if (!persona.esTitular) {
    return 'ACOMPAÑANDO';
  }
  const baseFaena = (persona.faena || 'REPASAR').trim().toUpperCase();
  if (baseFaena === MIXED_FAENA) {
    const { recoger, soltar } = getPersonaAnimalesByFaena(persona);
    const lines: string[] = [];
    if (recoger.length > 0) lines.push(`RECOGER ${recoger.length}`);
    if (soltar.length > 0) lines.push(`SOLTAR ${soltar.length}`);
    return lines.length > 0 ? lines.join('\n') : 'RECOGER Y SOLTAR';
  }
  const count = persona.animales?.length || 0;
  if ((baseFaena === 'RECOGER' || baseFaena === 'SOLTAR') && count > 0) {
    return `${baseFaena} ${count}`;
  }
  return baseFaena;
}

export function formatPlazasXlsx(persona: EntradaPersona): string {
  return formatGroupedAnimalValues(persona, (a) => (a.plazaNumero || '').trim().toUpperCase());
}

export function formatChipsXlsx(persona: EntradaPersona): string {
  return formatGroupedAnimalValues(persona, (a) => (a.identificacionChip || '').trim());
}

export function countWrappedLines(value: string, charsPerLine: number): number {
  if (!value) return 1;
  return value
    .split('\n')
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
}
