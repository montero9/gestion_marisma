import React from 'react';
import { Animal, Movement, User } from '../../types/marisma';
import { formatDateDDMMYY } from '../../utils/dateUtils';
import { toInputDate, fromInputDate } from '../../constants/capas';
import {
  RotateCcw,
  ArrowLeftRight,
  ArrowDownLeft,
  ArrowUpRight,
  Lock,
  Pencil,
  Trash2,
  Check,
} from 'lucide-react';

interface AnimalMovementsTabProps {
  currentUser: User;
  initialAnimal?: Animal | null;
  animalMovements: Movement[];
  editingMovementId: string | null;
  editMovDraft: Movement | null;
  setEditMovDraft: React.Dispatch<React.SetStateAction<Movement | null>>;
  isProcessingMovement: boolean;
  onRegisterMovement?: (animal: Animal) => void;
  onReoccupyPlaza?: (animal: Animal) => void;
  onUpdateMovement?: (movement: Movement) => Promise<void>;
  onDeleteMovement?: (movementId: string) => Promise<void>;
  onStartEditLatestMovement: (mov: Movement) => void;
  onCancelEditLatestMovement: () => void;
  onSaveEditLatestMovement: () => void;
  onDeleteLatestMovement: (mov: Movement) => void;
}

export const AnimalMovementsTab: React.FC<AnimalMovementsTabProps> = ({
  currentUser,
  initialAnimal,
  animalMovements,
  editingMovementId,
  editMovDraft,
  setEditMovDraft,
  isProcessingMovement,
  onRegisterMovement,
  onReoccupyPlaza,
  onUpdateMovement,
  onDeleteMovement,
  onStartEditLatestMovement,
  onCancelEditLatestMovement,
  onSaveEditLatestMovement,
  onDeleteLatestMovement,
}) => {
  return (
    <div className="space-y-4">
      {currentUser?.rol === 'ADMINISTRADOR' && onRegisterMovement && initialAnimal && (
        <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-amber-950">
              Control de Presencia en Marisma ({initialAnimal.plazaNumero || 'SIN PLAZA'})
            </p>
            <p className="text-[11px] text-amber-800">
              Registra entradas o salidas en la campaña {initialAnimal.campana}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onReoccupyPlaza &&
              (initialAnimal.estadoPresencia === 'FUERA' || initialAnimal.esPlazaVacante) && (
                <button
                  type="button"
                  onClick={() => onReoccupyPlaza(initialAnimal)}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reocupar Plaza</span>
                </button>
              )}
            <button
              type="button"
              onClick={() => onRegisterMovement(initialAnimal)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Registrar Entrada / Salida</span>
            </button>
          </div>
        </div>
      )}

      {animalMovements.length === 0 ? (
        <div className="text-center py-10 text-gray-500 text-xs bg-gray-50 border border-dashed border-gray-300 rounded-xl">
          Este animal no tiene movimientos registrados todavía.
        </div>
      ) : (
        <div className="space-y-3">
          {animalMovements.map((mov, index) => {
            const isLatest = index === 0;
            const isAdmin = currentUser?.rol === 'ADMINISTRADOR';
            const isEditingThis = editingMovementId === mov.id && editMovDraft;
            const isEntrada = mov.tipoMovimiento === 'ENTRADA';

            return (
              <div
                key={mov.id}
                className={`p-4 rounded-xl border transition ${
                  isLatest
                    ? 'bg-white border-emerald-300 shadow-xs'
                    : 'bg-gray-50/80 border-gray-200 opacity-90'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-gray-100">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        isEntrada
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                          : 'bg-rose-100 text-rose-800 border border-rose-300'
                      }`}
                    >
                      {isEntrada ? (
                        <ArrowDownLeft className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      )}
                      <span>{mov.tipoMovimiento}</span>
                    </span>
                    <span className="text-xs font-bold text-gray-900">
                      {formatDateDDMMYY(mov.fecha)}
                    </span>
                    {mov.campana && (
                      <span className="text-[11px] font-semibold bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200">
                        Campaña {mov.campana}
                      </span>
                    )}
                    {isLatest ? (
                      <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-600 text-white px-2 py-0.5 rounded-full">
                        Último movimiento
                      </span>
                    ) : (
                      <span
                        className="inline-flex items-center gap-1 text-[11px] text-gray-500 bg-gray-100 px-2 py-0.5 rounded border border-gray-200"
                        title="Solo se puede editar o eliminar el último movimiento para evitar inconsistencias"
                      >
                        <Lock className="w-3 h-3 text-gray-400" />
                        <span>Bloqueado</span>
                      </span>
                    )}
                  </div>

                  {isLatest && isAdmin && !isEditingThis && (
                    <div className="flex items-center gap-1.5">
                      {onUpdateMovement && (
                        <button
                          type="button"
                          disabled={isProcessingMovement}
                          onClick={() => onStartEditLatestMovement(mov)}
                          className="px-2.5 py-1 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          title="Editar último movimiento"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Editar</span>
                        </button>
                      )}
                      {onDeleteMovement && (
                        <button
                          type="button"
                          disabled={isProcessingMovement}
                          onClick={() => onDeleteLatestMovement(mov)}
                          className="px-2.5 py-1 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded-lg transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          title="Eliminar último movimiento y revertir estado"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Eliminar</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {isEditingThis && editMovDraft ? (
                  <div className="mt-3 space-y-3 bg-emerald-50/50 p-3.5 rounded-xl border border-emerald-200">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div>
                        <label className="block font-bold text-gray-700 mb-1">Tipo</label>
                        <select
                          value={editMovDraft.tipoMovimiento}
                          onChange={(e) =>
                            setEditMovDraft({
                              ...editMovDraft,
                              tipoMovimiento: e.target.value as 'ENTRADA' | 'SALIDA',
                              liberarPlaza:
                                e.target.value === 'SALIDA' ? editMovDraft.liberarPlaza : false,
                            })
                          }
                          className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg font-medium"
                        >
                          <option value="ENTRADA">ENTRADA</option>
                          <option value="SALIDA">SALIDA</option>
                        </select>
                      </div>

                      <div>
                        <label className="block font-bold text-gray-700 mb-1">Fecha</label>
                        <input
                          type="date"
                          value={toInputDate(editMovDraft.fecha)}
                          onChange={(e) =>
                            setEditMovDraft({
                              ...editMovDraft,
                              fecha: fromInputDate(e.target.value) || e.target.value,
                            })
                          }
                          className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg font-medium"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-gray-700 mb-1">Motivo</label>
                        <select
                          value={editMovDraft.motivo}
                          onChange={(e) =>
                            setEditMovDraft({
                              ...editMovDraft,
                              motivo: e.target.value as Movement['motivo'],
                            })
                          }
                          className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg font-medium"
                        >
                          <option value="ADJUDICACION">Adjudicación</option>
                          <option value="SANEAMIENTO">Saneamiento</option>
                          <option value="VENTA">Venta</option>
                          <option value="PARIDERA">Paridera</option>
                          <option value="RETIRADA_TEMPORAL">Retirada Temporal</option>
                          <option value="TRASLADO_CUADRA">Traslado a Cuadra</option>
                          <option value="FALLECIMIENTO">Fallecimiento</option>
                          <option value="OTRO">Otro</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block font-bold text-gray-700 mb-1">Nº Guía Sanitaria</label>
                        <input
                          type="text"
                          value={editMovDraft.numeroGuia || ''}
                          onChange={(e) =>
                            setEditMovDraft({ ...editMovDraft, numeroGuia: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg"
                          placeholder="Opcional"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-gray-700 mb-1">Guarda Responsable</label>
                        <input
                          type="text"
                          value={editMovDraft.guardaResponsable || ''}
                          onChange={(e) =>
                            setEditMovDraft({
                              ...editMovDraft,
                              guardaResponsable: e.target.value,
                            })
                          }
                          className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg"
                        />
                      </div>
                    </div>

                    {editMovDraft.tipoMovimiento === 'SALIDA' && (
                      <label className="flex items-center gap-2 text-xs font-semibold text-rose-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(editMovDraft.liberarPlaza)}
                          onChange={(e) =>
                            setEditMovDraft({
                              ...editMovDraft,
                              liberarPlaza: e.target.checked,
                            })
                          }
                          className="rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                        />
                        <span>Liberar plaza municipal (baja definitiva en campaña)</span>
                      </label>
                    )}

                    <div className="text-xs">
                      <label className="block font-bold text-gray-700 mb-1">Observaciones</label>
                      <textarea
                        rows={2}
                        value={editMovDraft.observaciones || ''}
                        onChange={(e) =>
                          setEditMovDraft({
                            ...editMovDraft,
                            observaciones: e.target.value,
                          })
                        }
                        className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isProcessingMovement}
                        onClick={onCancelEditLatestMovement}
                        className="px-3 py-1.5 bg-white border border-gray-300 text-gray-700 hover:bg-gray-100 rounded-lg text-xs font-bold transition cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={isProcessingMovement}
                        onClick={onSaveEditLatestMovement}
                        className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isProcessingMovement ? 'Guardando...' : 'Guardar Movimiento'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-gray-700">
                    <div>
                      <span className="font-semibold text-gray-500">Motivo:</span>{' '}
                      <span className="font-bold text-gray-900">{mov.motivo}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-gray-500">Titular en fecha:</span>{' '}
                      <span className="font-medium text-gray-900">{mov.propietario || '-'}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-gray-500">Plaza:</span>{' '}
                      <span className="font-mono font-bold text-gray-900">{mov.plazaNumero}</span>
                      {mov.liberarPlaza && (
                        <span className="ml-2 text-[10px] text-rose-700 font-bold">(Plaza liberada)</span>
                      )}
                    </div>
                    <div>
                      <span className="font-semibold text-gray-500">Guía / Guarda:</span>{' '}
                      <span>{mov.numeroGuia || 'Sin guía'}</span> ·{' '}
                      <span>{mov.guardaResponsable || '-'}</span>
                    </div>
                    {mov.observaciones && (
                      <div className="sm:col-span-2 bg-gray-50 p-2 rounded-lg border border-gray-100 text-gray-700 mt-1">
                        <span className="font-semibold text-gray-500">Observaciones:</span>{' '}
                        {mov.observaciones}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
