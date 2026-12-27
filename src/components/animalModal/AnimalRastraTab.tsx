import React from 'react';
import { AnimalType } from '../../types/marisma';
import { CAPAS_PELAJES, toInputDate, fromInputDate } from '../../constants/capas';
import { Baby, UserCheck, Users, UserPlus, AlertCircle, Calendar } from 'lucide-react';

export interface AnimalRastraTabProps {
  tipo: AnimalType;
  propietario: string;
  hasRastra: boolean;
  setHasRastra: React.Dispatch<React.SetStateAction<boolean>>;
  rastraOwnerMode: 'MISMO' | 'OTRO_CAMPANA' | 'EXTERNO';
  setRastraOwnerMode: React.Dispatch<React.SetStateAction<'MISMO' | 'OTRO_CAMPANA' | 'EXTERNO'>>;
  rastraPropietario: string;
  setRastraPropietario: React.Dispatch<React.SetStateAction<string>>;
  setRastraOwnerSearch: React.Dispatch<React.SetStateAction<string>>;
  setShowRastraOwnerPickerModal: React.Dispatch<React.SetStateAction<boolean>>;
  rastraExternalOwnerRef: React.RefObject<HTMLInputElement | null>;
  rastraChipRef: React.RefObject<HTMLInputElement | null>;
  rastraDateInputRef: React.RefObject<HTMLInputElement | null>;
  rastraChip: string;
  setRastraChip: React.Dispatch<React.SetStateAction<string>>;
  rastraUeln: string;
  setRastraUeln: React.Dispatch<React.SetStateAction<string>>;
  rastraNombre: string;
  setRastraNombre: React.Dispatch<React.SetStateAction<string>>;
  rastraFN: string;
  setRastraFN: React.Dispatch<React.SetStateAction<string>>;
  rastraCapa: string;
  setRastraCapa: React.Dispatch<React.SetStateAction<string>>;
  rastraSexo: 'H' | 'M';
  setRastraSexo: React.Dispatch<React.SetStateAction<'H' | 'M'>>;
  rastraFechaEntrada: string;
  setRastraFechaEntrada: React.Dispatch<React.SetStateAction<string>>;
  rastraFechaSalida: string;
  setRastraFechaSalida: React.Dispatch<React.SetStateAction<string>>;
  rastraObservaciones: string;
  setRastraObservaciones: React.Dispatch<React.SetStateAction<string>>;
}

export const AnimalRastraTab: React.FC<AnimalRastraTabProps> = ({
  tipo,
  propietario,
  hasRastra,
  setHasRastra,
  rastraOwnerMode,
  setRastraOwnerMode,
  rastraPropietario,
  setRastraPropietario,
  setRastraOwnerSearch,
  setShowRastraOwnerPickerModal,
  rastraExternalOwnerRef,
  rastraChipRef,
  rastraDateInputRef,
  rastraChip,
  setRastraChip,
  rastraUeln,
  setRastraUeln,
  rastraNombre,
  setRastraNombre,
  rastraFN,
  setRastraFN,
  rastraCapa,
  setRastraCapa,
  rastraSexo,
  setRastraSexo,
  rastraFechaEntrada,
  setRastraFechaEntrada,
  rastraFechaSalida,
  setRastraFechaSalida,
  rastraObservaciones,
  setRastraObservaciones,
}) => {
  const idsMatch =
    Boolean(rastraChip.trim() && rastraUeln.trim()) &&
    rastraChip.trim().replace(/\s+/g, '').toUpperCase() ===
      rastraUeln.trim().replace(/\s+/g, '').toUpperCase();

  return (
    <div className="space-y-4">
      <div className="px-3.5 py-2 bg-amber-50/70 border border-amber-200 rounded-xl flex items-center justify-between">
        <div>
          <h3 className="text-xs sm:text-sm font-bold text-amber-950 flex items-center gap-1.5">
            <Baby className="w-4 h-4 text-amber-700" />
            <span>Control de Rastra (Cría de este animal)</span>
          </h3>
        </div>

        <label className="flex items-center gap-2 cursor-pointer font-bold text-xs bg-white px-2.5 py-1.5 rounded-lg border border-amber-300 shadow-xs">
          <input
            type="checkbox"
            checked={hasRastra}
            onChange={(e) => {
              setHasRastra(e.target.checked);
              if (e.target.checked && !rastraPropietario) {
                setRastraPropietario(propietario);
              }
            }}
            className="w-4 h-4 text-amber-600 rounded focus:ring-amber-500"
          />
          <span>Tiene Rastra al pie</span>
        </label>
      </div>

      {hasRastra ? (
        <div className="space-y-4 p-4 bg-white border border-gray-200 rounded-xl">
          {/* Selector de Propietario de la Rastra con 3 opciones e iconos */}
          <div className="space-y-2.5">
            <label className="block text-xs font-bold text-gray-800">
              Propietario de la Rastra (Cría al pie)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setRastraOwnerMode('MISMO');
                  setRastraPropietario(propietario);
                }}
                className={`flex items-start gap-2.5 p-3 rounded-xl border-2 text-left transition cursor-pointer ${
                  rastraOwnerMode === 'MISMO'
                    ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950 shadow-xs'
                    : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'
                }`}
              >
                <UserCheck className={`w-5 h-5 shrink-0 mt-0.5 ${rastraOwnerMode === 'MISMO' ? 'text-emerald-700' : 'text-gray-400'}`} />
                <div>
                  <div className="text-xs font-bold leading-tight">Mismo que la madre</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">Titular oficial de la madre</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRastraOwnerMode('OTRO_CAMPANA');
                  if (rastraPropietario.trim().toUpperCase() === propietario.trim().toUpperCase()) {
                    setRastraPropietario('');
                  }
                  setRastraOwnerSearch('');
                  setShowRastraOwnerPickerModal(true);
                }}
                className={`flex items-start gap-2.5 p-3 rounded-xl border-2 text-left transition cursor-pointer ${
                  rastraOwnerMode === 'OTRO_CAMPANA'
                    ? 'border-amber-500 bg-amber-50/70 text-amber-950 shadow-xs'
                    : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'
                }`}
              >
                <Users className={`w-5 h-5 shrink-0 mt-0.5 ${rastraOwnerMode === 'OTRO_CAMPANA' ? 'text-amber-700' : 'text-gray-400'}`} />
                <div>
                  <div className="text-xs font-bold leading-tight">Otro ganadero (Campaña)</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">Elegir del censo actual</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRastraOwnerMode('EXTERNO');
                  if (rastraPropietario.trim().toUpperCase() === propietario.trim().toUpperCase()) {
                    setRastraPropietario('');
                  }
                }}
                className={`flex items-start gap-2.5 p-3 rounded-xl border-2 text-left transition cursor-pointer ${
                  rastraOwnerMode === 'EXTERNO'
                    ? 'border-amber-500 bg-amber-50/70 text-amber-950 shadow-xs'
                    : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'
                }`}
              >
                <UserPlus className={`w-5 h-5 shrink-0 mt-0.5 ${rastraOwnerMode === 'EXTERNO' ? 'text-amber-700' : 'text-gray-400'}`} />
                <div>
                  <div className="text-xs font-bold leading-tight">Persona externa</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">Introducir nombre manual</div>
                </div>
              </button>
            </div>

            {rastraOwnerMode === 'MISMO' && (
              <div className="px-3 py-2 bg-emerald-50/50 border border-emerald-200 rounded-lg text-xs font-semibold text-emerald-900">
                Propietario asignado: <span className="uppercase">{propietario || 'Sin titular asignado en la madre'}</span>
              </div>
            )}

            {rastraOwnerMode === 'OTRO_CAMPANA' && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 bg-amber-50/60 border border-amber-200 rounded-lg">
                <div className="text-xs font-semibold text-amber-950 truncate">
                  {rastraPropietario ? (
                    <>Propietario seleccionado: <span className="uppercase font-bold">{rastraPropietario}</span></>
                  ) : (
                    <span className="text-amber-700 font-normal">Ningún ganadero seleccionado todavía</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRastraOwnerSearch('');
                    setShowRastraOwnerPickerModal(true);
                  }}
                  className="shrink-0 text-xs font-bold px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-md transition cursor-pointer"
                >
                  {rastraPropietario ? 'Cambiar ganadero' : 'Elegir ganadero'}
                </button>
              </div>
            )}

            {rastraOwnerMode === 'EXTERNO' && (
              <input
                ref={rastraExternalOwnerRef}
                type="text"
                value={rastraPropietario}
                onChange={(e) => setRastraPropietario(e.target.value.toUpperCase())}
                placeholder="Nombre completo de la persona externa"
                className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white uppercase font-semibold text-gray-900 placeholder:text-gray-400 placeholder:font-normal placeholder:normal-case focus:ring-2 focus:ring-amber-500"
              />
            )}
          </div>

          <fieldset
            disabled={!rastraPropietario.trim()}
            className={`space-y-3 transition-opacity ${
              !rastraPropietario.trim() ? 'opacity-40 pointer-events-none select-none' : ''
            }`}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  {tipo === 'BOVINO' ? 'RASTRAS (Crotal Rastra) *' : 'RASTRA (Microchip Rastra) *'}
                </label>
                <input
                  ref={rastraChipRef}
                  type="text"
                  required
                  value={rastraChip}
                  onChange={(e) => setRastraChip(e.target.value.toUpperCase())}
                  placeholder="EJ. 724019010094786"
                  className={`w-full text-sm px-3 py-2 border rounded-lg font-mono text-gray-900 placeholder:text-gray-400 placeholder:font-normal ${
                    idsMatch ? 'border-rose-500 bg-rose-50 text-rose-900' : 'border-gray-300 bg-white'
                  }`}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  UELN Rastra
                </label>
                <input
                  type="text"
                  value={rastraUeln}
                  onChange={(e) => setRastraUeln(e.target.value.toUpperCase())}
                  placeholder="EJ. 724901000126052"
                  className={`w-full text-sm px-3 py-2 border rounded-lg font-mono uppercase placeholder:normal-case text-gray-900 placeholder:text-gray-400 placeholder:font-normal ${
                    idsMatch ? 'border-rose-500 bg-rose-50 text-rose-900' : 'border-gray-300 bg-white'
                  }`}
                />
              </div>
            </div>

            {idsMatch && (
              <div className="text-xs text-rose-800 bg-rose-50 p-2.5 rounded-lg border border-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <p className="font-bold">
                  {tipo === 'BOVINO'
                    ? 'El Crotal Rastra y el UELN Rastra no pueden ser iguales.'
                    : 'El Microchip Rastra y el UELN Rastra no pueden ser iguales.'}
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Nombre de la Rastra (Cría)
                </label>
                <input
                  type="text"
                  value={rastraNombre}
                  onChange={(e) => setRastraNombre(e.target.value.toUpperCase())}
                  placeholder="EJ. DUDOSO, JARDINERO JR..."
                  className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg font-bold text-gray-900 uppercase placeholder:text-gray-400 placeholder:font-normal placeholder:normal-case"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  FN Rastra (Nacimiento)
                </label>
                <div className="relative flex items-center">
                  <input
                    ref={rastraDateInputRef}
                    type="date"
                    value={toInputDate(rastraFN)}
                    onChange={(e) => {
                      if (e.target.value) {
                        setRastraFN(fromInputDate(e.target.value));
                      } else {
                        setRastraFN('');
                      }
                    }}
                    onClick={(e) => {
                      try {
                        (e.currentTarget as any).showPicker?.();
                      } catch {}
                    }}
                    className="w-full text-sm px-3 py-2 pr-10 border border-gray-300 rounded-lg font-mono focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                    title="Haz clic para abrir el calendario"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        rastraDateInputRef.current?.showPicker?.();
                      } catch {
                        rastraDateInputRef.current?.focus();
                      }
                    }}
                    className="absolute right-2 p-1.5 text-gray-400 hover:text-emerald-700 transition"
                    title="Abrir calendario"
                  >
                    <Calendar className="w-4 h-4 text-emerald-700" />
                  </button>
                </div>
                {rastraFN && (
                  <span className="text-[11px] text-emerald-700 font-mono mt-0.5 block">
                    Registrado: {rastraFN}
                  </span>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Capa Rastra
                </label>
                <select
                  value={rastraCapa}
                  onChange={(e) => setRastraCapa(e.target.value)}
                  className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white font-semibold focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                >
                  <option value="">-- Seleccionar Capa Rastra --</option>
                  {rastraCapa && !CAPAS_PELAJES.includes(rastraCapa) && (
                    <option value={rastraCapa}>{rastraCapa} (Actual)</option>
                  )}
                  {CAPAS_PELAJES.map((item, idx) => (
                    <option
                      key={`${item}-${idx}`}
                      value={item === '---------' ? '' : item}
                      disabled={item === '---------'}
                      className={item === '---------' ? 'font-bold text-gray-400 text-center tracking-widest' : ''}
                    >
                      {item}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Sexo Rastra
                </label>
                <select
                  value={rastraSexo}
                  onChange={(e) => setRastraSexo(e.target.value as 'H' | 'M')}
                  className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white font-semibold text-gray-900"
                >
                  <option value="H">Hembra (H)</option>
                  <option value="M">Macho (M)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-100">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  F ENTRD (Fecha Entrada Marisma)
                </label>
                <input
                  type="text"
                  value={rastraFechaEntrada}
                  onChange={(e) => setRastraFechaEntrada(e.target.value.toUpperCase())}
                  placeholder="DD/MM/AAAA"
                  className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg font-mono uppercase placeholder:normal-case"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  F SALIDA (Fecha Salida Marisma)
                </label>
                <input
                  type="text"
                  value={rastraFechaSalida}
                  onChange={(e) => setRastraFechaSalida(e.target.value.toUpperCase())}
                  placeholder="DD/MM/AAAA (o vacío si sigue dentro)"
                  className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg font-mono uppercase placeholder:normal-case"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Observaciones de la Rastra
              </label>
              <textarea
                rows={2}
                value={rastraObservaciones}
                onChange={(e) => setRastraObservaciones(e.target.value.toUpperCase())}
                placeholder="Anotaciones sobre la cría, estado sanitario, pendiente de marcaje o chip..."
                className="w-full text-xs px-3 py-2 border border-gray-300 rounded-lg uppercase placeholder:normal-case"
              />
            </div>
          </fieldset>
        </div>
      ) : (
        <div className="text-center py-10 bg-gray-50 rounded-xl border border-dashed border-gray-300 text-gray-500">
          <Baby className="w-10 h-10 text-gray-400 mx-auto mb-2 opacity-50" />
          <p className="text-sm font-semibold">Este animal no tiene rastra asignada actualmente</p>
          <p className="text-xs text-gray-400 mt-1">
            Marca la casilla superior si este animal tiene una cría al pie en la marisma.
          </p>
        </div>
      )}
    </div>
  );
};
