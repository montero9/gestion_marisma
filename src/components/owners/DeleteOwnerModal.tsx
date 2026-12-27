import React, { useState, useEffect, useMemo } from 'react';
import { Owner, Animal } from '../../types/marisma';
import { acquireBodyScrollLock } from '../../utils/scrollLock';
import { Trash2, AlertTriangle, ArrowRight, X, Loader2, Info } from 'lucide-react';
import { useBeforeUnloadGuard, ModalBlockingOverlay } from './OwnerModalShared';

// Delete Owner & Reassign Animals Modal Component
interface DeleteOwnerModalProps {
  owner: Owner;
  animals: Animal[];
  campaignOwners: Owner[];
  activeCampaign: string;
  isDeleting: boolean;
  onClose: () => void;
  onConfirm: (targetOwnerName?: string) => void;
}

export const DeleteOwnerModal: React.FC<DeleteOwnerModalProps> = ({
  owner,
  animals,
  campaignOwners,
  activeCampaign,
  isDeleting,
  onClose,
  onConfirm,
}) => {
  React.useEffect(() => {
    return acquireBodyScrollLock();
  }, []);

  useBeforeUnloadGuard(isDeleting);

  // Animales asignados a este propietario en esta campaña
  const assignedAnimals = useMemo(() => {
    const cleanName = owner.nombreCompleto.trim().toLowerCase();
    return animals.filter(
      (a) =>
        a.campana === activeCampaign &&
        (a.propietario.trim().toLowerCase() === cleanName ||
          (a.rastra && a.rastra.propietarioRastra.trim().toLowerCase() === cleanName))
    );
  }, [animals, owner, activeCampaign]);

  // Candidatos a recibir los animales (otros ganaderos en la campaña)
  const candidateOwners = useMemo(() => {
    return campaignOwners.filter((o) => o.id !== owner.id);
  }, [campaignOwners, owner]);

  const [selectedRecipient, setSelectedRecipient] = useState<string>(
    candidateOwners.length > 0 ? candidateOwners[0].nombreCompleto : ''
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const hasAnimals = assignedAnimals.length > 0;

  const handleConfirm = () => {
    if (isDeleting) return;
    if (hasAnimals) {
      if (!selectedRecipient) {
        setErrorMsg('Debe seleccionar obligatoriamente un ganadero receptor para los animales.');
        return;
      }
      onConfirm(selectedRecipient);
    } else {
      onConfirm(undefined);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overscroll-contain">
      <div className="relative bg-white rounded-2xl shadow-2xl max-w-lg w-full flex flex-col overflow-hidden border border-gray-200 animate-in fade-in zoom-in-95 duration-150">
        <ModalBlockingOverlay
          visible={isDeleting}
          title={hasAnimals ? 'Reasignando animales y eliminando ganadero...' : 'Eliminando ganadero...'}
          tone="rose"
        />
        <div
          className={`px-5 py-4 flex items-center justify-between shrink-0 text-white ${
            hasAnimals ? 'bg-amber-700' : 'bg-rose-700'
          }`}
        >
          <div className="flex items-center gap-2 font-bold text-sm sm:text-base">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>
              {hasAnimals
                ? 'Reasignación Obligatoria de Animales'
                : 'Confirmar Eliminación de Ganadero'}
            </span>
          </div>
          <button
            onClick={onClose}
            disabled={isDeleting}
            className="p-1 rounded text-white/80 hover:text-white disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs sm:text-sm">
          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-lg text-rose-900 font-medium">
              {errorMsg}
            </div>
          )}

          <div>
            <p className="text-gray-700 font-medium">
              Ganadero a dar de baja:{' '}
              <strong className="text-gray-900 font-bold">{owner.nombreCompleto}</strong>{' '}
              <span className="font-mono text-gray-500 font-normal">({owner.dniCif})</span>
            </p>
            <p className="text-gray-500 text-xs mt-0.5">
              Campaña de actuación: <strong>{activeCampaign}</strong>
            </p>
          </div>

          {hasAnimals ? (
            <div className="space-y-3">
              <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl space-y-2 text-amber-950">
                <div className="flex items-center gap-2 font-bold text-amber-900">
                  <Info className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    Este ganadero tiene {assignedAnimals.length} animal(es) asignados
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-amber-900/90">
                  En el sistema <strong className="font-bold">ningún animal puede quedar sin ganadero vinculado</strong>.
                  Para poder eliminar este titular, es obligatorio transferir todos sus animales registrados en la campaña actual a otro ganadero.
                </p>
              </div>

              {candidateOwners.length === 0 ? (
                <div className="p-3.5 bg-rose-50 border border-rose-300 rounded-xl text-rose-950 font-medium text-xs leading-relaxed">
                  No existen otros ganaderos registrados en la campaña <strong>{activeCampaign}</strong> a los que reasignar los animales. Debe crear previamente otro ganadero antes de poder dar de baja este registro.
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-gray-800">
                    Seleccionar nuevo titular para los {assignedAnimals.length} animales *
                  </label>
                  <select
                    value={selectedRecipient}
                    onChange={(e) => {
                      setSelectedRecipient(e.target.value);
                      setErrorMsg(null);
                    }}
                    disabled={isDeleting}
                    className="w-full text-xs sm:text-sm px-3 py-2.5 border border-gray-300 rounded-lg bg-white font-medium focus:ring-2 focus:ring-amber-500 focus:outline-none"
                  >
                    {candidateOwners.map((c) => (
                      <option key={c.id} value={c.nombreCompleto}>
                        {c.nombreCompleto} (DNI: {c.dniCif}
                        {c.asociacion ? ` - ${c.asociacion}` : ''})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          ) : (
            <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-xl text-gray-700 text-xs leading-relaxed">
              Este ganadero no tiene animales asignados en la campaña <strong>{activeCampaign}</strong>. Al confirmar, será retirado del censo de esta campaña.
            </div>
          )}

          <div className="pt-3 border-t border-gray-200 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isDeleting}
              className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={isDeleting || (hasAnimals && candidateOwners.length === 0)}
              className={`flex items-center gap-1.5 px-4 py-2 text-white font-bold rounded-lg shadow-xs transition disabled:opacity-50 disabled:cursor-not-allowed ${
                hasAnimals
                  ? 'bg-amber-700 hover:bg-amber-800'
                  : 'bg-rose-700 hover:bg-rose-800'
              }`}
            >
              {isDeleting ? (
                <span>Procesando...</span>
              ) : hasAnimals ? (
                <>
                  <ArrowRight className="w-4 h-4" />
                  <span>Reasignar Animales y Eliminar</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>Eliminar Ganadero</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
