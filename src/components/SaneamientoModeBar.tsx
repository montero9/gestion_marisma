import React, { useEffect, useState } from 'react';
import { Calendar, Check, ClipboardCheck, Loader2, RotateCcw, AlertTriangle, Filter, X } from 'lucide-react';
import type { CampaignSaneamientoDates } from '../types/marisma';
import { formatDateDDMMYYYY } from '../utils/dateUtils';

export type SaneamientoFilterValue =
  | ''
  | 'SIN_1'
  | 'CON_1'
  | 'SIN_2'
  | 'CON_2'
  | 'AMBOS'
  | 'NINGUNO';

export function formatSaneamientoShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const match = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return iso;
  return `${match[3]}/${match[2]}`;
}

export function matchesSaneamientoFilter(
  filter: SaneamientoFilterValue,
  s1?: boolean,
  s2?: boolean,
  isVacant = false
): boolean {
  if (!filter) return true;
  if (isVacant) return false;
  const v1 = Boolean(s1);
  const v2 = Boolean(s2);
  switch (filter) {
    case 'SIN_1':
      return !v1;
    case 'CON_1':
      return v1;
    case 'SIN_2':
      return !v2;
    case 'CON_2':
      return v2;
    case 'AMBOS':
      return v1 && v2;
    case 'NINGUNO':
      return !v1 && !v2;
    default:
      return true;
  }
}

export const SANEAMIENTO_FILTER_OPTIONS: Array<{ value: SaneamientoFilterValue; label: string }> = [
  { value: '', label: 'Todos' },
  { value: 'SIN_1', label: 'Sin 1º saneamiento' },
  { value: 'CON_1', label: 'Con 1º saneamiento' },
  { value: 'SIN_2', label: 'Sin 2º saneamiento' },
  { value: 'CON_2', label: 'Con 2º saneamiento' },
  { value: 'AMBOS', label: 'Ambos pasados' },
  { value: 'NINGUNO', label: 'Ninguno pasado' },
];

interface SaneamientoModeBarProps {
  campana: string;
  dates?: CampaignSaneamientoDates;
  s1Count: number;
  s2Count: number;
  totalEligible: number;
  entityLabel?: string;
  filterValue: SaneamientoFilterValue;
  onFilterChange: (value: SaneamientoFilterValue) => void;
  onSaveDates?: (campana: string, dates: CampaignSaneamientoDates) => Promise<boolean | void>;
}

export const SaneamientoModeBar: React.FC<SaneamientoModeBarProps> = ({
  campana,
  dates,
  s1Count,
  s2Count,
  totalEligible,
  entityLabel = 'animales',
  filterValue,
  onFilterChange,
  onSaveDates,
}) => {
  const savedS1 = dates?.saneamiento1Fecha || '';
  const savedS2 = dates?.saneamiento2Fecha || '';

  const [draftS1, setDraftS1] = useState(savedS1);
  const [draftS2, setDraftS2] = useState(savedS2);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setDraftS1(savedS1);
    setDraftS2(savedS2);
  }, [savedS1, savedS2, campana]);

  const isDirty = draftS1 !== savedS1 || draftS2 !== savedS2;
  const missingAnySavedDate = !savedS1 || !savedS2;

  const handleSave = async () => {
    if (!onSaveDates || isSaving || !isDirty) return;
    setIsSaving(true);
    try {
      await onSaveDates(campana, {
        saneamiento1Fecha: draftS1.trim() || null,
        saneamiento2Fecha: draftS2.trim() || null,
      });
    } catch {
      // El error ya se muestra mediante dialogService en el handler padre
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mt-3 rounded-xl border-2 border-teal-300 bg-teal-50/70 p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-teal-700 text-white shrink-0">
            <ClipboardCheck className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs sm:text-sm font-black text-teal-950 uppercase tracking-wide">
              Modo Saneamiento activo · Campaña {campana}
            </div>
            <div className="text-[11px] text-teal-800">
              Cada casilla se guarda automáticamente al pulsar. Para habilitar una casilla, su fecha debe estar guardada.
            </div>
          </div>
        </div>

        {/* Filtro rápido */}
        <div className="flex items-center gap-2 shrink-0">
          <Filter className="w-3.5 h-3.5 text-teal-800 shrink-0" />
          <label htmlFor="saneamiento-quick-filter" className="text-[11px] font-bold text-teal-900 whitespace-nowrap">
            Filtrar:
          </label>
          <select
            id="saneamiento-quick-filter"
            value={filterValue}
            onChange={(e) => onFilterChange(e.target.value as SaneamientoFilterValue)}
            className="text-xs font-semibold px-2.5 py-1.5 bg-white border border-teal-300 rounded-lg text-gray-800 focus:outline-none focus:ring-2 focus:ring-teal-500"
          >
            {SANEAMIENTO_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value || 'ALL'} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Fechas editables y progreso */}
      <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-2.5 items-stretch">
        {/* 1º Saneamiento */}
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 bg-white border border-teal-200 rounded-lg px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <Calendar className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <label htmlFor="san1-date-bar" className="text-xs font-bold text-gray-800 whitespace-nowrap">
              1º San.:
            </label>
            <input
              id="san1-date-bar"
              type="date"
              value={draftS1}
              onChange={(e) => setDraftS1(e.target.value)}
              disabled={!onSaveDates || isSaving}
              className="text-xs font-mono px-2 py-1 border border-gray-300 rounded bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-gray-100"
            />
            {draftS1 && onSaveDates && (
              <button
                type="button"
                onClick={() => setDraftS1('')}
                disabled={isSaving}
                title="Eliminar fecha del 1º saneamiento"
                aria-label="Eliminar fecha del 1º saneamiento"
                className="p-1 rounded text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <span
            className={`text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${
              savedS1
                ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                : 'bg-amber-100 text-amber-900 border border-amber-200'
            }`}
            title={`${s1Count} de ${totalEligible} ${entityLabel} con el 1º saneamiento pasado`}
          >
            {s1Count} / {totalEligible}
          </span>
        </div>

        {/* 2º Saneamiento */}
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 bg-white border border-teal-200 rounded-lg px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <Calendar className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <label htmlFor="san2-date-bar" className="text-xs font-bold text-gray-800 whitespace-nowrap">
              2º San.:
            </label>
            <input
              id="san2-date-bar"
              type="date"
              value={draftS2}
              onChange={(e) => setDraftS2(e.target.value)}
              disabled={!onSaveDates || isSaving}
              className="text-xs font-mono px-2 py-1 border border-gray-300 rounded bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-gray-100"
            />
            {draftS2 && onSaveDates && (
              <button
                type="button"
                onClick={() => setDraftS2('')}
                disabled={isSaving}
                title="Eliminar fecha del 2º saneamiento"
                aria-label="Eliminar fecha del 2º saneamiento"
                className="p-1 rounded text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <span
            className={`text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${
              savedS2
                ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                : 'bg-amber-100 text-amber-900 border border-amber-200'
            }`}
            title={`${s2Count} de ${totalEligible} ${entityLabel} con el 2º saneamiento pasado`}
          >
            {s2Count} / {totalEligible}
          </span>
        </div>

        {/* Acciones guardar / restablecer */}
        {onSaveDates && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleSave}
              disabled={!isDirty || isSaving}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                isDirty && !isSaving
                  ? 'bg-teal-700 hover:bg-teal-800 text-white shadow-xs cursor-pointer'
                  : 'bg-gray-200 text-gray-500 cursor-not-allowed'
              }`}
            >
              {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>Guardar fechas</span>
            </button>
            {isDirty && !isSaving && (
              <button
                type="button"
                onClick={() => {
                  setDraftS1(savedS1);
                  setDraftS2(savedS2);
                }}
                title="Descartar cambios en las fechas"
                className="p-2 rounded-lg border border-gray-300 bg-white text-gray-600 hover:bg-gray-100 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {missingAnySavedDate && (
        <div className="flex items-center gap-2 text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>
            {!savedS1 && !savedS2
              ? 'Faltan las fechas del 1º y 2º saneamiento en esta campaña. Guárdelas arriba para habilitar el marcado.'
              : !savedS1
              ? 'Falta la fecha del 1º saneamiento en esta campaña. Guárdela arriba para habilitar su casilla.'
              : 'Falta la fecha del 2º saneamiento en esta campaña. Guárdela arriba para habilitar su casilla.'}
          </span>
        </div>
      )}
    </div>
  );
};

interface SaneamientoColumnHeaderProps {
  dates?: CampaignSaneamientoDates;
  isActive: boolean;
  isReadOnly: boolean;
  onToggle: () => void;
}

export const SaneamientoColumnHeader: React.FC<SaneamientoColumnHeaderProps> = ({
  dates,
  isActive,
  isReadOnly,
  onToggle,
}) => {
  return (
    <>
      <div className="flex items-center justify-center gap-1.5">
        <span>SANEAMIENTO</span>
        {!isReadOnly && (
          <button
            type="button"
            role="switch"
            aria-checked={isActive}
            aria-label={isActive ? 'Desactivar Modo Saneamiento' : 'Activar Modo Saneamiento'}
            title={isActive ? 'Desactivar edición de saneamientos' : 'Activar edición de saneamientos'}
            onClick={onToggle}
            className={`relative inline-flex items-center w-7 h-4 rounded-full transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-1 focus-visible:ring-offset-gray-900 ${
              isActive ? 'bg-emerald-500' : 'bg-gray-600 hover:bg-gray-500'
            }`}
          >
            <span
              className={`inline-block w-3 h-3 bg-white rounded-full shadow-xs transform transition-transform ${
                isActive ? 'translate-x-3.5' : 'translate-x-0.5'
              }`}
            />
          </button>
        )}
      </div>
      <div
        className={`text-[10px] font-normal font-mono ${
          isActive && !isReadOnly ? 'text-teal-200' : 'text-gray-300'
        }`}
      >
        1º {formatSaneamientoShortDate(dates?.saneamiento1Fecha)} · 2º {formatSaneamientoShortDate(dates?.saneamiento2Fecha)}
      </div>
    </>
  );
};

interface SaneamientoCellProps {
  s1?: boolean;
  s2?: boolean;
  dates?: CampaignSaneamientoDates;
  editable: boolean;
  isVacant?: boolean;
  onToggle?: (patch: { saneamiento1?: boolean; saneamiento2?: boolean }) => void;
}

export const SaneamientoCell: React.FC<SaneamientoCellProps> = ({
  s1 = false,
  s2 = false,
  dates,
  editable,
  isVacant = false,
  onToggle,
}) => {
  if (isVacant) {
    return <span className="text-xs text-gray-400">-</span>;
  }

  const d1 = dates?.saneamiento1Fecha || null;
  const d2 = dates?.saneamiento2Fecha || null;
  const d1Label = d1 ? formatDateDDMMYYYY(d1) : 'Fecha sin definir en campaña';
  const d2Label = d2 ? formatDateDDMMYYYY(d2) : 'Fecha sin definir en campaña';

  if (editable && onToggle) {
    const canToggle1 = Boolean(d1 || s1);
    const canToggle2 = Boolean(d2 || s2);

    return (
      <div
        className="flex items-center justify-center gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          type="checkbox"
          checked={Boolean(s1)}
          disabled={!canToggle1}
          aria-label="1º Saneamiento"
          title={
            !d1 && !s1
              ? 'Establezca primero la fecha del 1º saneamiento en la campaña'
              : `1º Saneamiento: ${s1 ? 'Pasado' : 'Pendiente'} (${d1Label})`
          }
          onChange={(e) => onToggle({ saneamiento1: e.target.checked })}
          className="w-4 h-4 accent-emerald-600 rounded cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
        />

        <input
          type="checkbox"
          checked={Boolean(s2)}
          disabled={!canToggle2}
          aria-label="2º Saneamiento"
          title={
            !d2 && !s2
              ? 'Establezca primero la fecha del 2º saneamiento en la campaña'
              : `2º Saneamiento: ${s2 ? 'Pasado' : 'Pendiente'} (${d2Label})`
          }
          onChange={(e) => onToggle({ saneamiento2: e.target.checked })}
          className="w-4 h-4 accent-emerald-600 rounded cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
        />
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center gap-3">
      <span
        role="img"
        aria-label={`1º Saneamiento: ${s1 ? 'Pasado' : 'Pendiente'} (${d1Label})`}
        title={`1º Saneamiento: ${s1 ? 'Pasado' : 'Pendiente'} (${d1Label})`}
        className={`w-4 h-4 rounded border inline-flex items-center justify-center ${
          s1
            ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
            : d1
            ? 'bg-gray-50/70 border-gray-200'
            : 'bg-gray-50/40 border-gray-200/70'
        }`}
      >
        {s1 && <Check className="w-2.5 h-2.5 stroke-[2.5]" aria-hidden="true" />}
      </span>
      <span
        role="img"
        aria-label={`2º Saneamiento: ${s2 ? 'Pasado' : 'Pendiente'} (${d2Label})`}
        title={`2º Saneamiento: ${s2 ? 'Pasado' : 'Pendiente'} (${d2Label})`}
        className={`w-4 h-4 rounded border inline-flex items-center justify-center ${
          s2
            ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
            : d2
            ? 'bg-gray-50/70 border-gray-200'
            : 'bg-gray-50/40 border-gray-200/70'
        }`}
      >
        {s2 && <Check className="w-2.5 h-2.5 stroke-[2.5]" aria-hidden="true" />}
      </span>
    </div>
  );
};
