import { EntradaRemesa } from '../../types/marisma';

export const normalizeText = (s?: string | null): string =>
  (s || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

export const hasChangesAfterSent = (remesa: EntradaRemesa): boolean => {
  if (remesa.estado !== 'ENVIADO' || !remesa.fechaEnvioEmail || !remesa.actualizadoEn) return false;
  const sentMs = new Date(remesa.fechaEnvioEmail).getTime();
  const updatedMs = new Date(remesa.actualizadoEn).getTime();
  if (isNaN(sentMs) || isNaN(updatedMs)) return false;
  return updatedMs - sentMs > 5000;
};

export const formatFechaHora = (fechaIso?: string): string => {
  if (!fechaIso) return '';
  try {
    const d = new Date(fechaIso);
    if (isNaN(d.getTime())) return '';
    return `${d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' })} · ${d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`;
  } catch {
    return '';
  }
};
