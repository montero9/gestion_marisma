import React, { useEffect, useState } from 'react';
import { Association, Owner } from '../types/marisma';
import { normalizeDni } from '../utils/pigganComparison';
import { UserPlus, X, AlertCircle, CheckCircle, Loader2, History } from 'lucide-react';

interface PigganQuickOwnerModalProps {
  isOpen: boolean;
  onClose: () => void;
  campana: string;
  initialNombre: string;
  initialDniCif: string;
  historicalOwner?: Owner | null;
  campaignOwners: Owner[];
  associations: Association[];
  onCreateOwner: (owner: Owner) => Promise<Owner>;
  onCreated: (owner: Owner) => void;
}

export const PigganQuickOwnerModal: React.FC<PigganQuickOwnerModalProps> = ({
  isOpen,
  onClose,
  campana,
  initialNombre,
  initialDniCif,
  historicalOwner = null,
  campaignOwners,
  associations,
  onCreateOwner,
  onCreated,
}) => {
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [dniCif, setDniCif] = useState('');
  const [telefono, setTelefono] = useState('');
  const [email, setEmail] = useState('');
  const [direccion, setDireccion] = useState('');
  const [municipio, setMunicipio] = useState('HINOJOS');
  const [codigoRega, setCodigoRega] = useState('');
  const [asociacion, setAsociacion] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setIsSaving(false);
    setNombreCompleto((historicalOwner?.nombreCompleto || initialNombre || '').trim().toUpperCase());
    setDniCif((historicalOwner?.dniCif || initialDniCif || '').trim().toUpperCase());
    setTelefono((historicalOwner?.telefono || '').trim());
    setEmail((historicalOwner?.email || '').trim());
    setDireccion((historicalOwner?.direccion || '').trim());
    setMunicipio((historicalOwner?.municipio || 'HINOJOS').trim().toUpperCase());
    setCodigoRega((historicalOwner?.codigoRega || '').trim().toUpperCase());
    setAsociacion((historicalOwner?.asociacion || '').trim());
  }, [isOpen, initialNombre, initialDniCif, historicalOwner]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const cleanDni = normalizeDni(dniCif);
  const duplicateOwner = cleanDni
    ? campaignOwners.find((o) => normalizeDni(o.dniCif) === cleanDni)
    : undefined;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isSaving) return;

    const cleanName = nombreCompleto.trim().toUpperCase();
    if (!cleanName) {
      setErrorMsg('El nombre completo del ganadero es obligatorio.');
      return;
    }

    if (duplicateOwner) {
      setErrorMsg(
        `Ya existe un ganadero en la campaña ${campana} con ese DNI/CIF: ${duplicateOwner.nombreCompleto}.`
      );
      return;
    }

    setErrorMsg('');
    setIsSaving(true);
    try {
      const newOwner: Owner = {
        id: `own-${Date.now()}`,
        campana,
        nombreCompleto: cleanName,
        dniCif: dniCif.trim().toUpperCase(),
        telefono: telefono.trim().toUpperCase(),
        email: email.trim(),
        direccion: direccion.trim().toUpperCase(),
        municipio: municipio.trim().toUpperCase() || 'HINOJOS',
        codigoRega: codigoRega.trim().toUpperCase(),
        asociacion: asociacion.trim().toUpperCase(),
        notas: historicalOwner?.notas || '',
      };
      const saved = await onCreateOwner(newOwner);
      onCreated(saved);
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo dar de alta al ganadero.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="bg-amber-600 text-white px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-5 h-5 shrink-0" />
            <div>
              <h3 className="text-sm sm:text-base font-bold">Alta rápida de ganadero</h3>
              <p className="text-[11px] text-amber-100">Campaña {campana} · Desde datos de PIGGAN</p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="p-1.5 rounded-lg text-amber-100 hover:text-white hover:bg-amber-700 transition cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="p-5 space-y-3.5">
          {historicalOwner && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-start gap-2">
              <History className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <span>
                Este titular ya figuraba en la campaña <strong>{historicalOwner.campana}</strong>. Se han precargado sus datos para darlo de alta en <strong>{campana}</strong>.
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 bg-rose-50 border border-rose-300 rounded-lg text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Nombre Completo / Razón Social *
              </label>
              <input
                type="text"
                autoFocus
                required
                value={nombreCompleto}
                onChange={(e) => setNombreCompleto(e.target.value.toUpperCase())}
                className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg font-bold uppercase focus:ring-2 focus:ring-amber-500 outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">DNI / CIF</label>
                <input
                  type="text"
                  value={dniCif}
                  onChange={(e) => setDniCif(e.target.value.toUpperCase())}
                  placeholder="EJ. 12345678A"
                  className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg font-mono uppercase focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Teléfono</label>
                <input
                  type="text"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder="Opcional"
                  className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Municipio</label>
                <input
                  type="text"
                  value={municipio}
                  onChange={(e) => setMunicipio(e.target.value.toUpperCase())}
                  className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg uppercase focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Código REGA</label>
                <input
                  type="text"
                  value={codigoRega}
                  onChange={(e) => setCodigoRega(e.target.value.toUpperCase())}
                  placeholder="Opcional"
                  className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg font-mono uppercase focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Opcional"
                  className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Asociación</label>
                <select
                  value={asociacion}
                  onChange={(e) => setAsociacion(e.target.value)}
                  className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-amber-500 outline-none"
                >
                  <option value="">-- Ninguna / Independiente --</option>
                  {asociacion && !associations.some((a) => a.nombre === asociacion) && (
                    <option value={asociacion}>{asociacion}</option>
                  )}
                  {associations.map((a) => (
                    <option key={a.id} value={a.nombre}>
                      {a.nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Dirección</label>
              <input
                type="text"
                value={direccion}
                onChange={(e) => setDireccion(e.target.value.toUpperCase())}
                placeholder="Opcional"
                className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg uppercase focus:ring-2 focus:ring-amber-500 outline-none"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-gray-200 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg transition cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving || Boolean(duplicateOwner)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:bg-gray-300 disabled:text-gray-500 text-white text-xs font-bold rounded-lg shadow-xs transition cursor-pointer"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Creando...</span>
                </>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4" />
                  <span>Dar de alta y asignar</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
