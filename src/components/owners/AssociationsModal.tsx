import React, { useState, useRef, useEffect } from 'react';
import { Association, Owner } from '../../types/marisma';
import { acquireBodyScrollLock } from '../../utils/scrollLock';
import { dialogService } from '../../services/dialogService';
import {
  X,
  Plus,
  Edit2,
  Trash2,
  Check,
  Building2,
  AlertTriangle,
  AlertCircle,
  Loader2,
  Save,
} from 'lucide-react';
import { useBeforeUnloadGuard, ModalBlockingOverlay } from './OwnerModalShared';

// Associations Management Modal Component
interface AssociationsModalProps {
  associations: Association[];
  owners: Owner[];
  isReadOnly?: boolean;
  onClose: () => void;
  onSaveAssociation: (association: Association, isUpdate?: boolean) => Promise<void>;
  onDeleteAssociation: (id: string, reassignTo?: string) => Promise<void>;
}

export const AssociationsModal: React.FC<AssociationsModalProps> = ({
  associations,
  owners,
  isReadOnly = false,
  onClose,
  onSaveAssociation,
  onDeleteAssociation,
}) => {
  React.useEffect(() => {
    return acquireBodyScrollLock();
  }, []);

  const [nombre, setNombre] = useState('');
  const [cif, setCif] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [submittingAction, setSubmittingAction] = useState<'saving' | 'deleting' | null>(null);
  const isSubmitting = submittingAction !== null;
  const isSubmittingRef = useRef(false);

  useBeforeUnloadGuard(isSubmitting);

  const handleSafeClose = () => {
    if (isSubmittingRef.current) return;
    onClose();
  };

  // Estado para modal de confirmación inteligente de eliminación
  const [associationToDelete, setAssociationToDelete] = useState<Association | null>(null);
  const [reassignChoice, setReassignChoice] = useState<'SIN_ASOCIACION' | 'OTRA_ASOCIACION'>('SIN_ASOCIACION');
  const [targetAssociationNombre, setTargetAssociationNombre] = useState<string>('');

  const handleStartEdit = (asoc: Association) => {
    if (isSubmittingRef.current) return;
    setEditingId(asoc.id);
    setNombre(asoc.nombre);
    setCif(asoc.cif);
    setFeedback(null);
  };

  const handleResetForm = () => {
    if (isSubmittingRef.current) return;
    setEditingId(null);
    setNombre('');
    setCif('');
    setFeedback(null);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    if (!nombre.trim() || !cif.trim()) {
      setFeedback({ type: 'error', message: 'El nombre y el CIF son campos obligatorios.' });
      return;
    }

    isSubmittingRef.current = true;
    setSubmittingAction('saving');
    setFeedback(null);

    const isUpdate = Boolean(editingId);
    const saved: Association = {
      id: editingId || `asoc-${Date.now()}`,
      nombre: nombre.trim(),
      cif: cif.trim().toUpperCase(),
      creadoEn: new Date().toISOString(),
    };

    try {
      await onSaveAssociation(saved, isUpdate);
      setEditingId(null);
      setNombre('');
      setCif('');
      setFeedback({
        type: 'success',
        message: isUpdate
          ? `Asociación "${saved.nombre}" actualizada correctamente.`
          : `Asociación "${saved.nombre}" creada y registrada con éxito.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Error al guardar la asociación.',
      });
    } finally {
      isSubmittingRef.current = false;
      setSubmittingAction(null);
    }
  };

  // Inicio de proceso de eliminación
  const handleInitiateDelete = (asoc: Association) => {
    if (isSubmittingRef.current) return;
    setFeedback(null);
    const associatedCount = owners.filter(
      (o) => o.asociacion?.trim().toLowerCase() === asoc.nombre.trim().toLowerCase()
    ).length;

    if (associatedCount === 0) {
      // Si no tiene socios, confirmación simple estándar
      dialogService
        .confirm({
          title: 'Eliminar Asociación',
          message: `¿Estás seguro de eliminar la asociación "${asoc.nombre}"?`,
          isDestructive: true,
          confirmText: 'Eliminar',
        })
        .then((confirmed) => {
          if (confirmed) {
            executeDelete(asoc.id);
          }
        });
    } else {
      // Si tiene socios, abrir el diálogo interactivo de reasignación
      setAssociationToDelete(asoc);
      setReassignChoice('SIN_ASOCIACION');
      // Por defecto la primera otra asociación si existe
      const otherAsocs = associations.filter((a) => a.id !== asoc.id);
      setTargetAssociationNombre(otherAsocs.length > 0 ? otherAsocs[0].nombre : '');
    }
  };

  const executeDelete = async (id: string, reassignTo?: string) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSubmittingAction('deleting');
    try {
      await onDeleteAssociation(id, reassignTo);
      setAssociationToDelete(null);
      setFeedback({
        type: 'success',
        message: 'Asociación eliminada correctamente.',
      });
      if (editingId === id) {
        setEditingId(null);
        setNombre('');
        setCif('');
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Error al eliminar la asociación.',
      });
    } finally {
      isSubmittingRef.current = false;
      setSubmittingAction(null);
    }
  };

  const handleConfirmInteractiveDelete = () => {
    if (isSubmittingRef.current || !associationToDelete) return;
    const reassignTo = reassignChoice === 'SIN_ASOCIACION' ? '' : targetAssociationNombre;
    executeDelete(associationToDelete.id, reassignTo);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overscroll-contain">
      <div className="relative bg-white rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden border border-gray-200 flex flex-col max-h-[90vh]">
        <ModalBlockingOverlay
          visible={isSubmitting && !associationToDelete}
          title={submittingAction === 'deleting' ? 'Eliminando asociación...' : 'Guardando asociación...'}
          tone={submittingAction === 'deleting' ? 'rose' : 'emerald'}
        />
        {/* Modal Header */}
        <div className="bg-[#0b5333] text-white px-5 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-emerald-300" />
            <h2 className="text-base font-bold">
              Gestión de Asociaciones de Propietarios
            </h2>
          </div>
          <button
            type="button"
            onClick={handleSafeClose}
            disabled={isSubmitting}
            className="p-1 rounded text-emerald-200 hover:text-white transition disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 space-y-5 overflow-y-auto overscroll-contain flex-1">
          {/* Feedback Banner */}
          {feedback && (
            <div
              className={`p-3 rounded-xl border flex items-center gap-2.5 text-xs font-semibold animate-in fade-in ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-rose-50 border-rose-300 text-rose-900'
              }`}
            >
              {feedback.type === 'success' ? (
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          {/* Form to Add / Edit Association */}
          {!isReadOnly && (
          <form
            onSubmit={handleFormSubmit}
            className={`p-4 rounded-xl border space-y-3 text-xs sm:text-sm transition ${
              editingId
                ? 'bg-blue-50/70 border-blue-200'
                : 'bg-emerald-50/60 border-emerald-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className={`font-bold text-xs uppercase tracking-wide flex items-center gap-1.5 ${
                editingId ? 'text-blue-900' : 'text-emerald-950'
              }`}>
                {editingId ? (
                  <>
                    <Edit2 className="w-3.5 h-3.5 text-blue-600" />
                    <span>Modificar Asociación</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Añadir Nueva Asociación</span>
                  </>
                )}
              </h3>
              {editingId && (
                <span className="text-[11px] bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full border border-blue-200">
                  Modo Edición
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Nombre de la Asociación *
                </label>
                <input
                  type="text"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value.toUpperCase())}
                  placeholder="EJ. ASOCIACIÓN DE GANADEROS DE HINOJOS"
                  className="w-full text-xs sm:text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white uppercase font-medium placeholder:normal-case focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  CIF *
                </label>
                <input
                  type="text"
                  value={cif}
                  onChange={(e) => setCif(e.target.value.toUpperCase())}
                  placeholder="EJ. G21458921"
                  className="w-full text-xs sm:text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white uppercase font-mono placeholder:normal-case focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                  required
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              {editingId && (
                <button
                  type="button"
                  onClick={handleResetForm}
                  className="px-3 py-1.5 text-xs font-semibold text-gray-600 hover:text-gray-900 transition"
                  disabled={isSubmitting}
                >
                  Cancelar edición
                </button>
              )}
              <button
                type="submit"
                disabled={isSubmitting}
                className={`flex items-center gap-1.5 px-4 py-2 text-white text-xs font-bold rounded-lg shadow-xs transition disabled:opacity-50 ${
                  editingId
                    ? 'bg-blue-600 hover:bg-blue-700'
                    : 'bg-[#008744] hover:bg-[#00743a]'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {isSubmitting
                    ? 'Guardando...'
                    : editingId
                    ? 'Actualizar Asociación'
                    : 'Guardar Asociación'}
                </span>
              </button>
            </div>
          </form>
          )}

          {/* List of Registered Associations */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-gray-900 text-xs uppercase tracking-wide">
                Asociaciones Registradas ({associations.length})
              </h3>
              <span className="text-[11px] text-gray-400">
                Gestión en tiempo real
              </span>
            </div>

            {associations.length === 0 ? (
              <p className="text-xs text-gray-400 italic text-center py-6 bg-gray-50 rounded-xl border border-dashed border-gray-200">
                No hay asociaciones registradas. Añade la primera con el formulario superior.
              </p>
            ) : (
              <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden max-h-60 overflow-y-auto">
                {associations.map((asoc) => {
                  const associatedOwnersCount = owners.filter(
                    (o) => o.asociacion?.trim().toLowerCase() === asoc.nombre.trim().toLowerCase()
                  ).length;
                  const isCurrentEditing = editingId === asoc.id;

                  return (
                    <div
                      key={asoc.id}
                      className={`p-3 flex items-center justify-between gap-3 text-xs transition ${
                        isCurrentEditing ? 'bg-blue-50/80 border-l-4 border-blue-600' : 'bg-white hover:bg-gray-50'
                      }`}
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-bold text-gray-900 text-sm flex items-center gap-2 flex-wrap">
                          <span className="truncate">{asoc.nombre}</span>
                          <span className="font-mono text-xs bg-gray-100 text-gray-700 px-2 py-0.5 rounded border border-gray-200 shrink-0">
                            CIF: {asoc.cif}
                          </span>
                        </div>
                        <p className="text-gray-500 text-[11px] flex items-center gap-1.5">
                          <span className={`inline-block w-2 h-2 rounded-full ${associatedOwnersCount > 0 ? 'bg-emerald-500' : 'bg-gray-300'}`}></span>
                          <span className="font-medium text-gray-700">{associatedOwnersCount}</span> socios ganaderos vinculados
                        </p>
                      </div>

                      {!isReadOnly && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStartEdit(asoc)}
                            disabled={isSubmitting}
                            className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded transition disabled:opacity-40"
                            title="Editar asociación"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleInitiateDelete(asoc)}
                            disabled={isSubmitting}
                            className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded transition disabled:opacity-40"
                            title="Eliminar asociación"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-gray-200 flex justify-end bg-gray-50 shrink-0">
          <button
            type="button"
            onClick={handleSafeClose}
            disabled={isSubmitting}
            className="px-4 py-2 bg-white border border-gray-300 hover:bg-gray-100 text-gray-800 text-xs font-bold rounded-lg transition shadow-xs disabled:opacity-50"
          >
            Cerrar Ventana
          </button>
        </div>
      </div>

      {/* Sub-modal: Confirmación interactiva de eliminación con socios vinculados */}
      {associationToDelete && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in">
          <div className="relative bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-rose-200">
            <ModalBlockingOverlay
              visible={isSubmitting}
              title="Reasignando socios y eliminando asociación..."
              tone="rose"
            />
            <div className="bg-rose-600 text-white px-5 py-4 flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold">
                Eliminar Asociación con Socios Vinculados
              </h3>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-rose-900">
                <p className="font-semibold text-xs leading-relaxed">
                  La asociación <span className="font-bold underline">{associationToDelete.nombre}</span> tiene{' '}
                  <span className="font-black text-rose-700">
                    {
                      owners.filter(
                        (o) =>
                          o.asociacion?.trim().toLowerCase() ===
                          associationToDelete.nombre.trim().toLowerCase()
                      ).length
                    }{' '}
                    socio(s) ganadero(s)
                  </span>{' '}
                  asignados.
                </p>
                <p className="mt-1 text-[11px] text-rose-700">
                  Para proceder con la eliminación, debes indicar qué hacer con dichos socios:
                </p>
              </div>

              {/* Opciones de destino para los socios */}
              <div className="space-y-3">
                <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 hover:bg-gray-50 cursor-pointer transition">
                  <input
                    type="radio"
                    name="reassignChoice"
                    checked={reassignChoice === 'SIN_ASOCIACION'}
                    onChange={() => setReassignChoice('SIN_ASOCIACION')}
                    className="mt-0.5 text-emerald-600 focus:ring-emerald-500"
                  />
                  <div>
                    <span className="font-bold text-gray-900 block text-xs">
                      1. Dejar como "Sin Asociación / Particular"
                    </span>
                    <span className="text-[11px] text-gray-500 block">
                      Se desvinculará a los ganaderos de esta asociación, dejándolos como titulares particulares sin pertenencia a ninguna entidad.
                    </span>
                  </div>
                </label>

                {associations.filter((a) => a.id !== associationToDelete.id).length > 0 && (
                  <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 hover:bg-gray-50 cursor-pointer transition">
                    <input
                      type="radio"
                      name="reassignChoice"
                      checked={reassignChoice === 'OTRA_ASOCIACION'}
                      onChange={() => setReassignChoice('OTRA_ASOCIACION')}
                      className="mt-0.5 text-emerald-600 focus:ring-emerald-500"
                    />
                    <div className="flex-1">
                      <span className="font-bold text-gray-900 block text-xs">
                        2. Traspasar y reasignar todos los socios a otra asociación
                      </span>
                      <span className="text-[11px] text-gray-500 block mb-2">
                        Se actualizará automáticamente la ficha de todos los ganaderos afectados a la asociación que elijas a continuación:
                      </span>

                      {reassignChoice === 'OTRA_ASOCIACION' && (
                        <select
                          value={targetAssociationNombre}
                          onChange={(e) => setTargetAssociationNombre(e.target.value)}
                          className="w-full text-xs px-3 py-2 border border-gray-300 rounded-lg bg-white font-medium focus:ring-2 focus:ring-emerald-500"
                        >
                          {associations
                            .filter((a) => a.id !== associationToDelete.id)
                            .map((a) => (
                              <option key={a.id} value={a.nombre}>
                                {a.nombre} (CIF: {a.cif})
                              </option>
                            ))}
                        </select>
                      )}
                    </div>
                  </label>
                )}
              </div>

              {/* Botones de acción del submodal */}
              <div className="pt-3 border-t border-gray-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAssociationToDelete(null)}
                  disabled={isSubmitting}
                  className="px-3 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 transition"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmInteractiveDelete}
                  disabled={
                    isSubmitting ||
                    (reassignChoice === 'OTRA_ASOCIACION' && !targetAssociationNombre)
                  }
                  className="flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-lg shadow-xs transition disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isSubmitting ? 'Eliminando...' : 'Confirmar y Eliminar'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
