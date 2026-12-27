import React from 'react';
import { EntradaPersona } from '../../types/marisma';
import { UserPlus, X, Check } from 'lucide-react';

export interface ManualAcompModalState {
  titular: EntradaPersona;
  nombre: string;
  dni: string;
}

interface EntradaAcompananteManualModalProps {
  modalState: ManualAcompModalState;
  setModalState: React.Dispatch<React.SetStateAction<ManualAcompModalState | null>>;
  dniInputRef: React.RefObject<HTMLInputElement | null>;
  onConfirm: (titular: EntradaPersona, nombre: string, dni: string) => void;
}

export const EntradaAcompananteManualModal: React.FC<EntradaAcompananteManualModalProps> = ({
  modalState,
  setModalState,
  dniInputRef,
  onConfirm,
}) => {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={() => setModalState(null)}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 bg-[#0b5333] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-emerald-200" aria-hidden="true" />
            <h3 className="text-sm sm:text-base font-bold">
              Acompañante Manual (No censado)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setModalState(null)}
            className="p-1 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800 transition cursor-pointer"
            aria-label="Cerrar submodal de acompañante manual"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <span className="block text-xs font-bold text-gray-700 mb-1">
              Nombre y Apellidos *
            </span>
            <input
              type="text"
              autoComplete="one-time-code"
              data-lpignore="true"
              data-form-type="other"
              value={modalState.nombre}
              onChange={(e) =>
                setModalState((prev) =>
                  prev ? { ...prev, nombre: e.target.value.toUpperCase() } : null
                )
              }
              className="w-full text-sm px-3.5 py-2 bg-gray-50 border border-gray-300 rounded-xl font-bold text-gray-900 uppercase focus:ring-2 focus:ring-emerald-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <span className="block text-xs font-bold text-gray-700 mb-1">
              DNI / NIE (opcional)
            </span>
            <input
              ref={dniInputRef}
              type="text"
              autoComplete="one-time-code"
              data-lpignore="true"
              data-form-type="other"
              value={modalState.dni}
              onChange={(e) =>
                setModalState((prev) =>
                  prev ? { ...prev, dni: e.target.value.toUpperCase() } : null
                )
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' && modalState.nombre.trim()) {
                  e.preventDefault();
                  const { titular, nombre, dni } = modalState;
                  setModalState(null);
                  onConfirm(titular, nombre, dni);
                }
              }}
              placeholder="EJ. 12345678A"
              className="w-full text-sm px-3.5 py-2 bg-white border-2 border-emerald-500 rounded-xl font-mono font-semibold text-gray-900 uppercase placeholder:normal-case placeholder:font-normal placeholder:text-gray-400 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
            />
            <p className="mt-1.5 text-[11px] text-gray-500">
              Si no dispones del DNI puedes dejarlo en blanco.
            </p>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => setModalState(null)}
            className="px-4 py-2 bg-white hover:bg-gray-100 text-gray-700 border border-gray-300 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!modalState.nombre.trim()}
            onClick={() => {
              const { titular, nombre, dni } = modalState;
              setModalState(null);
              onConfirm(titular, nombre, dni);
            }}
            className="px-4 py-2 bg-[#008744] hover:bg-[#00743a] text-white rounded-xl text-xs sm:text-sm font-bold transition shadow-xs disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>Confirmar y Añadir</span>
          </button>
        </div>
      </div>
    </div>
  );
};
