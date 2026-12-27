import React from 'react';
import { EntradaPersona, Owner } from '../../types/marisma';
import { Search, Plus, Users, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';

interface EntradaPaso3AcompanantesProps {
  activeTitular: EntradaPersona;
  acompList: EntradaPersona[];
  currentDayLabel?: string;
  cupoCount: number;
  cupoExcedido: boolean;
  readOnly: boolean;
  autofillNonce: string;
  acompDropdownRef: React.RefObject<HTMLDivElement | null>;
  isAcompDropdownOpen: boolean;
  setIsAcompDropdownOpen: React.Dispatch<React.SetStateAction<boolean>>;
  acompananteQuery: string;
  setAcompananteQuery: React.Dispatch<React.SetStateAction<string>>;
  filteredAcompOwners: Owner[];
  onAddAcompananteWithName: (titular: EntradaPersona, name: string, owner?: Owner) => void;
  onUpdatePersona: (personaId: string, patch: Partial<EntradaPersona>) => void;
  onRemovePersona: (personaId: string) => void;
  onGoToStep: (step: 1 | 2 | 3 | 4) => void;
}

export const EntradaPaso3Acompanantes: React.FC<EntradaPaso3AcompanantesProps> = ({
  activeTitular,
  acompList,
  currentDayLabel,
  cupoCount,
  cupoExcedido,
  readOnly,
  autofillNonce,
  acompDropdownRef,
  isAcompDropdownOpen,
  setIsAcompDropdownOpen,
  acompananteQuery,
  setAcompananteQuery,
  filteredAcompOwners,
  onAddAcompananteWithName,
  onUpdatePersona,
  onRemovePersona,
  onGoToStep,
}) => {
  const cupoPct = Math.min(100, Math.round((cupoCount / 7) * 100));

  return (
    <div className="space-y-4">
      {/* Barra Visual de Progreso del Cupo */}
      <div className={`p-3 rounded-xl border ${cupoExcedido ? 'bg-amber-50 border-amber-300' : 'bg-emerald-50/70 border-emerald-200'}`}>
        <div className="flex items-center justify-between text-xs font-bold mb-1.5">
          <span className={cupoExcedido ? 'text-amber-900' : 'text-emerald-950'}>
            Cupo {currentDayLabel}: {cupoCount} / 7 personas ocupadas {cupoExcedido && '(Excepcional)'}
          </span>
          <span className={cupoExcedido ? 'text-amber-700' : 'text-emerald-700'}>{cupoPct}%</span>
        </div>
        <div className="w-full h-2 bg-white/80 rounded-full overflow-hidden border border-gray-200/80">
          <div
            className={`h-full transition-all duration-300 ${cupoExcedido ? 'bg-amber-500' : 'bg-[#008744]'}`}
            style={{ width: `${cupoPct}%` }}
          />
        </div>
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white shadow-xs p-4 sm:p-5 space-y-4">
        <div className="border-b border-gray-100 pb-2.5">
          <h3 className="text-sm sm:text-base font-black text-gray-900">
            ¿Viajan acompañantes con {activeTitular.nombreApellidos || 'este titular'}?
          </h3>
        </div>

        {/* Buscador Inline Único para Acompañantes */}
        {!readOnly && (
          <div ref={acompDropdownRef} className="relative">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-emerald-700 absolute left-3 top-2.5 pointer-events-none" aria-hidden="true" />
                <input
                  type="text"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={isAcompDropdownOpen}
                  id={`fld-${autofillNonce}-acomp-s`}
                  name={`fld-${autofillNonce}-acomp-s`}
                  autoComplete="one-time-code"
                  data-lpignore="true"
                  data-form-type="other"
                  spellCheck={false}
                  aria-label="Buscar acompañante en el censo o escribir nombre nuevo"
                  value={acompananteQuery}
                  onFocus={() => setIsAcompDropdownOpen(true)}
                  onClick={() => setIsAcompDropdownOpen(true)}
                  onChange={(e) => {
                    setAcompananteQuery(e.target.value.toUpperCase());
                    setIsAcompDropdownOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && acompananteQuery.trim()) {
                      e.preventDefault();
                      onAddAcompananteWithName(activeTitular, acompananteQuery);
                    }
                  }}
                  placeholder="Buscar acompañante en censo o escribir nombre nuevo..."
                  className="w-full text-xs sm:text-sm pl-9 pr-3 py-2 bg-white border border-gray-300 rounded-xl uppercase placeholder:normal-case focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (acompananteQuery.trim()) {
                    onAddAcompananteWithName(activeTitular, acompananteQuery);
                  } else {
                    setIsAcompDropdownOpen((prev) => !prev);
                  }
                }}
                className="px-4 py-2 bg-[#008744] hover:bg-[#00743a] text-white text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Añadir</span>
              </button>
            </div>

            {isAcompDropdownOpen && filteredAcompOwners.length > 0 && (
              <div className="absolute z-20 mt-1 w-full bg-white border border-emerald-200 rounded-xl shadow-lg max-h-52 overflow-y-auto divide-y divide-gray-100">
                <div className="px-3 py-1.5 bg-emerald-50/80 text-[11px] font-bold text-emerald-900 sticky top-0">
                  Ganaderos censados disponibles (pulse para añadir como acompañante):
                </div>
                {filteredAcompOwners.map((owner) => (
                  <button
                    key={owner.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onAddAcompananteWithName(activeTitular, owner.nombreCompleto, owner);
                      setIsAcompDropdownOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-emerald-50 transition flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div>
                      <p className="text-xs font-bold text-gray-900">{owner.nombreCompleto}</p>
                      <p className="text-[11px] text-gray-500 font-mono">
                        {owner.dniCif ? `DNI: ${owner.dniCif}` : 'Sin DNI'}
                      </p>
                    </div>
                    <Plus className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Lista de Acompañantes Añadidos */}
        {acompList.length === 0 ? (
          <div className="p-4 bg-gray-50 border border-dashed border-gray-300 rounded-xl text-center">
            <p className="text-xs text-gray-500 italic">
              No viajan acompañantes en este vehículo. Si viaja solo, pulsa directamente en Siguiente.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {acompList.map((acomp) => (
              <div
                key={acomp.id}
                className="p-3 bg-emerald-50/40 border border-emerald-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                      {acomp.nombreApellidos}
                    </p>
                    <span className="text-[10px] font-bold text-emerald-700">
                      {acomp.ownerId ? 'Socio Censado' : 'Acompañante Manual'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    id={`fld-${autofillNonce}-acomp-dni-${acomp.id}`}
                    name={`fld-${autofillNonce}-acomp-dni-${acomp.id}`}
                    autoComplete="one-time-code"
                    data-lpignore="true"
                    data-form-type="other"
                    disabled={readOnly}
                    aria-label={`DNI de ${acomp.nombreApellidos}`}
                    value={acomp.dni || ''}
                    onChange={(e) => onUpdatePersona(acomp.id, { dni: e.target.value.toUpperCase() })}
                    placeholder="Sin DNI (opcional)"
                    className={`w-36 text-xs px-2.5 py-1.5 border rounded-lg focus:ring-2 font-mono uppercase disabled:bg-gray-50 placeholder:normal-case ${
                      !acomp.dni?.trim()
                        ? 'border-amber-400 bg-amber-50/80 text-amber-950 placeholder:text-amber-700/80 focus:ring-amber-500'
                        : 'border-gray-300 bg-white text-gray-900 focus:ring-emerald-600'
                    }`}
                  />
                  {!readOnly && (
                    <button
                      type="button"
                      aria-label={`Eliminar acompañante ${acomp.nombreApellidos}`}
                      onClick={() => onRemovePersona(acomp.id)}
                      className="p-1.5 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                      title="Eliminar acompañante"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Navegación Paso 3 */}
        <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onGoToStep(2)}
            className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs sm:text-sm font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            <span>Anterior</span>
          </button>

          <button
            type="button"
            onClick={() => onGoToStep(4)}
            className="px-5 py-2 bg-[#008744] hover:bg-[#00743a] text-white text-xs sm:text-sm font-bold rounded-xl shadow-sm transition flex items-center gap-1.5 cursor-pointer"
          >
            <span>Siguiente: Ganado y Guías</span>
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
