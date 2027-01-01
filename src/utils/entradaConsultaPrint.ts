import { EntradaPersona, Owner } from '../types/marisma';
import { formatDateDDMMYYYY } from './dateUtils';

export interface ConsultaPrintSubject {
  nombre: string;
  dni: string;
  telefono: string;
  codigoRega: string;
  asociacion: string;
  esBusquedaLibreMultiple: boolean;
  personasCoincidentes: string[];
}

export interface ConsultaPrintFilters {
  periodoTexto: string;
  faenaTexto: string;
  rolTexto: string;
  alcanceTexto: string;
}

const findFirstNonEmpty = (values: (string | undefined)[]): string => {
  for (const val of values) {
    const trimmed = (val || '').trim();
    if (trimmed) return trimmed;
  }
  return '';
};

const getUniqueNames = (personas: EntradaPersona[]): string[] => {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const p of personas) {
    const raw = (p.nombreApellidos || '').trim();
    if (!raw) continue;
    const key = raw.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(raw);
  }

  return unique;
};

export function buildConsultaPrintSubject(
  selectedOwner: Owner | null,
  searchQuery: string,
  personas: EntradaPersona[]
): ConsultaPrintSubject {
  if (selectedOwner) {
    const nombre = (selectedOwner.nombreCompleto || '').trim();
    return {
      nombre,
      dni: (selectedOwner.dniCif || '').trim() || findFirstNonEmpty(personas.map((p) => p.dni)),
      telefono:
        (selectedOwner.telefono || '').trim() || findFirstNonEmpty(personas.map((p) => p.telefono)),
      codigoRega: (selectedOwner.codigoRega || '').trim(),
      asociacion: (selectedOwner.asociacion || '').trim(),
      esBusquedaLibreMultiple: false,
      personasCoincidentes: nombre ? [nombre] : [],
    };
  }

  const uniqueNames = getUniqueNames(personas);

  if (uniqueNames.length === 1) {
    return {
      nombre: uniqueNames[0],
      dni: findFirstNonEmpty(personas.map((p) => p.dni)),
      telefono: findFirstNonEmpty(personas.map((p) => p.telefono)),
      codigoRega: '',
      asociacion: '',
      esBusquedaLibreMultiple: false,
      personasCoincidentes: uniqueNames,
    };
  }

  if (uniqueNames.length > 1) {
    return {
      nombre: searchQuery.trim(),
      dni: '',
      telefono: '',
      codigoRega: '',
      asociacion: '',
      esBusquedaLibreMultiple: true,
      personasCoincidentes: uniqueNames,
    };
  }

  return {
    nombre: searchQuery.trim() || 'Sin especificar',
    dni: '',
    telefono: '',
    codigoRega: '',
    asociacion: '',
    esBusquedaLibreMultiple: false,
    personasCoincidentes: [],
  };
}

export function buildConsultaPrintFilters(params: {
  fechaDesde: string;
  fechaHasta: string;
  filtroFaena: string;
  filtroRol: string;
  incluirBorradores: boolean;
  activeCampaign: string;
}): ConsultaPrintFilters {
  const { fechaDesde, fechaHasta, filtroFaena, filtroRol, incluirBorradores, activeCampaign } =
    params;

  let periodoTexto: string;
  if (fechaDesde && fechaHasta) {
    periodoTexto = `Del ${formatDateDDMMYYYY(fechaDesde)} al ${formatDateDDMMYYYY(fechaHasta)}`;
  } else if (fechaDesde) {
    periodoTexto = `Desde el ${formatDateDDMMYYYY(fechaDesde)}`;
  } else if (fechaHasta) {
    periodoTexto = `Hasta el ${formatDateDDMMYYYY(fechaHasta)}`;
  } else {
    periodoTexto = `Toda la campaña (${activeCampaign})`;
  }

  const faenaMap: Record<string, string> = {
    TODAS: 'Todas las faenas',
    REPASAR: 'Solo Repasar (Revisión)',
    SOLTAR: 'Solo Sueltas',
    RECOGER: 'Solo Recogidas',
    RECOGER_SOLTAR: 'Recoger y Soltar',
  };

  const rolMap: Record<string, string> = {
    TODOS: 'Titular o Acompañante',
    TITULAR: 'Solo Titular (Conductor)',
    ACOMPANANTE: 'Solo Acompañante',
  };

  return {
    periodoTexto,
    faenaTexto: faenaMap[filtroFaena] ?? filtroFaena,
    rolTexto: rolMap[filtroRol] ?? filtroRol,
    alcanceTexto: incluirBorradores
      ? 'Solicitudes enviadas y borradores'
      : 'Solo solicitudes enviadas',
  };
}

export function buildConsultaPrintTitle(
  subject: ConsultaPrintSubject,
  activeCampaign: string
): string {
  const safeName = subject.nombre
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const safeCampaign = activeCampaign
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  const suffix = safeCampaign ? ` (${safeCampaign})` : '';

  if (safeName && safeName !== 'Sin especificar') {
    return `Informe Entradas - ${safeName}${suffix}`;
  }
  return `Informe Entradas Marisma${suffix}`;
}
