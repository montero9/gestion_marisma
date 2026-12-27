import React from 'react';
import { EntradaRemesa } from '../../types/marisma';
import { Calendar, Check, Star, ShieldAlert, AlertCircle, ChevronRight } from 'lucide-react';

interface ScheduleCardsInfo {
  MIE_JUE: { shortRangeLabel: string };
  SAB_DOM: { shortRangeLabel: string };
}

interface EntradaPaso1DiasProps {
  formData: EntradaRemesa;
  setFormData: React.Dispatch<React.SetStateAction<EntradaRemesa>>;
  readOnly: boolean;
  selectedScheduleType: 'MIE_JUE' | 'SAB_DOM' | 'LIBRE';
  scheduleCardsInfo: ScheduleCardsInfo;
  extraDate: string;
  applyScheduleType: (type: 'MIE_JUE' | 'SAB_DOM' | 'LIBRE', customDate?: string) => void;
  dateConflictInfo: {
    sentConflict?: EntradaRemesa | null;
    draftConflict?: EntradaRemesa | null;
  };
  onSwitchToRemesa?: (targetRemesa: EntradaRemesa) => void;
  onGoToStep2: () => void;
}

export const EntradaPaso1Dias: React.FC<EntradaPaso1DiasProps> = ({
  formData,
  setFormData,
  readOnly,
  selectedScheduleType,
  scheduleCardsInfo,
  extraDate,
  applyScheduleType,
  dateConflictInfo,
  onSwitchToRemesa,
  onGoToStep2,
}) => {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base sm:text-lg font-black text-gray-900">
          ¿Para qué días es esta solicitud?
        </h3>
        <span className="text-xs font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 px-3 py-1 rounded-full">
          Campaña {formData.campana}
        </span>
      </div>

      {/* 3 Tarjetas Visuales Grandes para Selección de Jornada */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {/* Tarjeta 1: Miércoles y Jueves */}
        <button
          type="button"
          disabled={readOnly}
          onClick={() => applyScheduleType('MIE_JUE')}
          className={`relative p-4 rounded-xl border-2 text-left transition cursor-pointer flex flex-col justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-default ${
            selectedScheduleType === 'MIE_JUE'
              ? 'border-[#008744] bg-emerald-50/70 shadow-sm'
              : 'border-gray-200 bg-white hover:border-emerald-300 hover:bg-gray-50/60'
          }`}
        >
          <div className="flex items-start justify-between gap-2 w-full">
            <div className={`p-2 rounded-lg ${selectedScheduleType === 'MIE_JUE' ? 'bg-[#008744] text-white' : 'bg-gray-100 text-gray-600'}`}>
              <Calendar className="w-5 h-5" aria-hidden="true" />
            </div>
            {selectedScheduleType === 'MIE_JUE' && (
              <span className="w-6 h-6 rounded-full bg-[#008744] text-white flex items-center justify-center">
                <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
              </span>
            )}
          </div>
          <div>
            <p className="text-sm font-black text-gray-900">Miércoles y Jueves</p>
            <p className="inline-block mt-1 text-xs font-bold text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded-md">
              {scheduleCardsInfo.MIE_JUE.shortRangeLabel}
            </p>
            <p className="text-xs text-gray-500 mt-1.5">Turno ordinario entre semana</p>
          </div>
        </button>

        {/* Tarjeta 2: Sábado y Domingo */}
        <button
          type="button"
          disabled={readOnly}
          onClick={() => applyScheduleType('SAB_DOM')}
          className={`relative p-4 rounded-xl border-2 text-left transition cursor-pointer flex flex-col justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-default ${
            selectedScheduleType === 'SAB_DOM'
              ? 'border-[#008744] bg-emerald-50/70 shadow-sm'
              : 'border-gray-200 bg-white hover:border-emerald-300 hover:bg-gray-50/60'
          }`}
        >
          <div className="flex items-start justify-between gap-2 w-full">
            <div className={`p-2 rounded-lg ${selectedScheduleType === 'SAB_DOM' ? 'bg-[#008744] text-white' : 'bg-gray-100 text-gray-600'}`}>
              <Calendar className="w-5 h-5" aria-hidden="true" />
            </div>
            {selectedScheduleType === 'SAB_DOM' && (
              <span className="w-6 h-6 rounded-full bg-[#008744] text-white flex items-center justify-center">
                <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
              </span>
            )}
          </div>
          <div>
            <p className="text-sm font-black text-gray-900">Sábado y Domingo</p>
            <p className="inline-block mt-1 text-xs font-bold text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded-md">
              {scheduleCardsInfo.SAB_DOM.shortRangeLabel}
            </p>
            <p className="text-xs text-gray-500 mt-1.5">Turno ordinario fin de semana</p>
          </div>
        </button>

        {/* Tarjeta 3: Día Extraordinario */}
        <div
          onClick={() => !readOnly && applyScheduleType('LIBRE', extraDate)}
          className={`relative p-4 rounded-xl border-2 text-left transition flex flex-col justify-between gap-2.5 ${
            readOnly ? '' : 'cursor-pointer'
          } ${
            selectedScheduleType === 'LIBRE'
              ? 'border-[#008744] bg-emerald-50/70 shadow-sm'
              : 'border-gray-200 bg-white hover:border-emerald-300 hover:bg-gray-50/60'
          }`}
        >
          <div className="flex items-start justify-between gap-2 w-full">
            <div className={`p-2 rounded-lg ${selectedScheduleType === 'LIBRE' ? 'bg-[#008744] text-white' : 'bg-gray-100 text-gray-600'}`}>
              <Star className="w-5 h-5" aria-hidden="true" />
            </div>
            {selectedScheduleType === 'LIBRE' && (
              <span className="w-6 h-6 rounded-full bg-[#008744] text-white flex items-center justify-center">
                <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
              </span>
            )}
          </div>
          <div>
            <p className="text-sm font-black text-gray-900">Día Extraordinario</p>
            {selectedScheduleType === 'LIBRE' ? (
              <div className="mt-1.5" onClick={(e) => e.stopPropagation()}>
                <label htmlFor="extra-date-picker" className="sr-only">
                  Seleccionar fecha extraordinaria
                </label>
                <input
                  id="extra-date-picker"
                  type="date"
                  disabled={readOnly}
                  value={extraDate}
                  onChange={(e) => {
                    if (e.target.value) applyScheduleType('LIBRE', e.target.value);
                  }}
                  className="w-full text-xs font-bold px-2.5 py-1 bg-white border border-emerald-400 rounded-md text-emerald-950 focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            ) : (
              <p className="inline-block mt-1 text-xs font-bold text-gray-600 bg-gray-100 px-2 py-0.5 rounded-md">
                Fecha personalizada
              </p>
            )}
            <p className="text-xs text-gray-500 mt-1.5">Autorización especial fuera de turno</p>
          </div>
        </div>
      </div>

      {/* Previsualización y edición del Título Oficial XLSX */}
      <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="titulo-oficial-ods" className="block text-xs font-bold text-gray-700 mb-1">
            Título Oficial en el Archivo XLSX
          </label>
          <input
            id="titulo-oficial-ods"
            type="text"
            disabled={readOnly}
            value={formData.tituloOficial}
            onChange={(e) => setFormData({ ...formData, tituloOficial: e.target.value.toUpperCase() })}
            className="w-full text-xs px-3 py-2 bg-white border border-gray-300 rounded-lg font-bold text-gray-900 focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 uppercase placeholder:normal-case disabled:bg-gray-100"
          />
        </div>

        <div>
          <label htmlFor="descripcion-dias-autorizados" className="block text-xs font-bold text-gray-700 mb-1">
            Descripción de Días Autorizados
          </label>
          <input
            id="descripcion-dias-autorizados"
            type="text"
            disabled={readOnly}
            value={formData.diasTexto}
            onChange={(e) => setFormData({ ...formData, diasTexto: e.target.value })}
            className="w-full text-xs px-3 py-2 bg-white border border-gray-300 rounded-lg text-gray-900 focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 disabled:bg-gray-100"
          />
        </div>
      </div>

      {/* Aviso / Bloqueo si ya existe una remesa para estas fechas */}
      {!readOnly && dateConflictInfo.sentConflict && (
        <div className="p-4 bg-rose-50 border-2 border-rose-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="text-xs sm:text-sm font-black text-rose-950">
                Ya existe una solicitud ENVIADA para estas fechas
              </p>
              <p className="text-xs text-rose-800">
                Remesa existente: <strong>{dateConflictInfo.sentConflict.tituloOficial}</strong>. Para añadir o cambiar datos de esos días, edita la remesa ya enviada en lugar de crear una duplicada.
              </p>
            </div>
          </div>
          {onSwitchToRemesa && (
            <button
              type="button"
              onClick={() => onSwitchToRemesa(dateConflictInfo.sentConflict!)}
              className="px-3.5 py-2 bg-rose-700 hover:bg-rose-800 text-white rounded-lg text-xs font-bold transition shrink-0 cursor-pointer shadow-xs"
            >
              Abrir remesa enviada para editar
            </button>
          )}
        </div>
      )}

      {!readOnly && !dateConflictInfo.sentConflict && dateConflictInfo.draftConflict && (
        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-xs font-bold text-amber-950">
                Ya existe un borrador para estas fechas ({dateConflictInfo.draftConflict.tituloOficial})
              </p>
              <p className="text-[11px] text-amber-800">
                Puedes abrir ese borrador existente para continuar trabajando en la misma solicitud.
              </p>
            </div>
          </div>
          {onSwitchToRemesa && (
            <button
              type="button"
              onClick={() => onSwitchToRemesa(dateConflictInfo.draftConflict!)}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition shrink-0 cursor-pointer"
            >
              Abrir borrador existente
            </button>
          )}
        </div>
      )}

      {/* Botón Siguiente del Paso 1 */}
      <div className="flex justify-end pt-1">
        <button
          type="button"
          disabled={!readOnly && Boolean(dateConflictInfo.sentConflict)}
          onClick={onGoToStep2}
          className="px-5 py-2.5 bg-[#008744] hover:bg-[#00743a] disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold rounded-xl shadow-sm transition flex items-center gap-2 cursor-pointer"
        >
          <span>Siguiente: Titular y Vehículo</span>
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
