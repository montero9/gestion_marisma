import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Owner, Association } from '../../types/marisma';
import { acquireBodyScrollLock } from '../../utils/scrollLock';
import { normalizeOwnerName, validateDniNieCif } from '../../utils/dniValidator';
import {
  X,
  Save,
  Check,
  AlertTriangle,
  Info,
  Sparkles,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { useBeforeUnloadGuard, ModalBlockingOverlay } from './OwnerModalShared';

// Owner Modal Component
interface OwnerModalProps {
  owner: Owner | null;
  associations: Association[];
  activeCampaign: string;
  campaignOwners: Owner[];
  allOwners: Owner[];
  onClose: () => void;
  onSave: (owner: Owner) => Promise<void> | void;
}

export const OwnerModal: React.FC<OwnerModalProps> = ({
  owner,
  associations,
  activeCampaign,
  campaignOwners,
  allOwners,
  onClose,
  onSave,
}) => {
  React.useEffect(() => {
    return acquireBodyScrollLock();
  }, []);

  const dniInputRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (!owner) {
      const timer = setTimeout(() => {
        dniInputRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [owner]);

  const [nombreCompleto, setNombreCompleto] = useState(owner?.nombreCompleto || '');
  const [dniCif, setDniCif] = useState(owner?.dniCif || '');
  const [telefono, setTelefono] = useState(owner?.telefono || '');
  const [email, setEmail] = useState(owner?.email || '');
  const [direccion, setDireccion] = useState(owner?.direccion || '');
  const [municipio, setMunicipio] = useState(owner?.municipio || 'Hinojos (Huelva)');
  const [codigoRega, setCodigoRega] = useState(owner?.codigoRega || '');
  const [asociacion, setAsociacion] = useState(owner?.asociacion || '');
  const [notas, setNotas] = useState(owner?.notas || '');
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useBeforeUnloadGuard(isSaving);

  const handleSafeClose = () => {
    if (isSavingRef.current) return;
    onClose();
  };

  // Validación oficial compartida importada desde ../../utils/dniValidator

  const cleanDni = dniCif.trim().toUpperCase();
  const cleanName = nombreCompleto.trim().toUpperCase();

  const dniValidation = useMemo(() => {
    if (owner) return { isValid: true };
    return validateDniNieCif(dniCif);
  }, [dniCif, owner]);

  const isDniValid = dniValidation.isValid;

  // Buscar si ya existe este DNI en la campaña actual (normalizando espacios, puntos y guiones)
  const duplicateInCurrentCampaign = useMemo(() => {
    const normInput = (dniCif || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (!normInput || normInput.length < 3) return null;
    return campaignOwners.find((o) => {
      if (owner && o.id === owner.id) return false;
      const normOwnerDni = (o.dniCif || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      return normOwnerDni === normInput;
    }) || null;
  }, [campaignOwners, dniCif, owner]);

  // Buscar coincidencia histórica por DNI en otras campañas (no en la actual)
  const historicalMatch = useMemo(() => {
    const normInput = (dniCif || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (!normInput || normInput.length < 3) return null;
    if (duplicateInCurrentCampaign) return null;
    return allOwners.find((o) => {
      if (owner && o.id === owner.id) return false;
      const isCurrentCamp = !o.campana || o.campana === activeCampaign;
      if (isCurrentCamp) return false;
      const normOwnerDni = (o.dniCif || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      return normOwnerDni === normInput;
    }) || null;
  }, [allOwners, dniCif, owner, activeCampaign, duplicateInCurrentCampaign]);

  // Si encontramos ganadero histórico al escribir un DNI válido, autocompletar automáticamente
  useEffect(() => {
    if (!owner && isDniValid && !duplicateInCurrentCampaign && historicalMatch) {
      if (!nombreCompleto || nombreCompleto === historicalMatch.nombreCompleto) {
        setNombreCompleto(historicalMatch.nombreCompleto);
        setTelefono(historicalMatch.telefono || '');
        setEmail(historicalMatch.email || '');
        setDireccion(historicalMatch.direccion || '');
        setMunicipio(historicalMatch.municipio || 'Hinojos (Huelva)');
        setCodigoRega(historicalMatch.codigoRega || '');
        setAsociacion(historicalMatch.asociacion || '');
        setNotas(historicalMatch.notas || '');
      }
    }
  }, [historicalMatch, isDniValid, duplicateInCurrentCampaign, owner]);

  const isFormUnlocked = Boolean(owner || (isDniValid && !duplicateInCurrentCampaign));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingRef.current) return;
    const cDni = dniCif.trim().toUpperCase();
    const cName = nombreCompleto.trim().toUpperCase();

    if (!cName || !cDni) {
      setErrorMsg('Nombre completo y DNI/CIF son campos obligatorios');
      return;
    }

    // Validación oficial de la letra del DNI/CIF si es nuevo registro
    if (!owner) {
      const val = validateDniNieCif(cDni);
      if (!val.isValid) {
        setErrorMsg(val.message || 'La letra del DNI no es correcta.');
        return;
      }
    }

    // 1. Evitar duplicar el mismo DNI en la misma campaña
    if (duplicateInCurrentCampaign) {
      setErrorMsg(
        `El DNI/CIF "${cDni}" ya está registrado en la campaña actual (${activeCampaign}) para "${duplicateInCurrentCampaign.nombreCompleto}".`
      );
      return;
    }

    // 2. Control de unicidad histórica: el DNI no puede asignarse a un titular con nombre distinto
    if (historicalMatch) {
      const matchNameNorm = normalizeOwnerName(historicalMatch.nombreCompleto);
      const curNameNorm = normalizeOwnerName(cName);
      if (matchNameNorm !== curNameNorm) {
        setErrorMsg(
          `Conflicto de DNI: El DNI/CIF "${cDni}" ya pertenece en el censo histórico a "${historicalMatch.nombreCompleto}". No se permite registrar este DNI a nombre de "${cName}" para no alterar las estadísticas ni duplicar la identidad del titular.`
        );
        return;
      }
    }

    if (!asociacion.trim()) {
      setErrorMsg('Debe seleccionar una asociación de pertenencia.');
      return;
    }

    const saved: Owner = {
      id: owner?.id || `owner-${Date.now()}`,
      campana: owner?.campana || activeCampaign,
      nombreCompleto: cName,
      dniCif: cDni,
      telefono: telefono.trim(),
      email: email.trim(),
      direccion: direccion.trim(),
      municipio: municipio.trim(),
      codigoRega: codigoRega.trim().toUpperCase(),
      asociacion: asociacion.trim(),
      notas: notas.trim(),
    };

    isSavingRef.current = true;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await onSave(saved);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al guardar los datos');
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overscroll-contain">
      <div className="relative bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden border border-gray-200">
        <ModalBlockingOverlay visible={isSaving} title="Guardando propietario..." />
        <div className="bg-[#0b5333] text-white px-5 py-4 flex items-center justify-between shrink-0">
          <h2 className="text-base font-bold">
            {owner ? `Editar Propietario: ${owner.nombreCompleto}` : 'Nuevo Propietario'}
          </h2>
          <button
            type="button"
            onClick={handleSafeClose}
            disabled={isSaving}
            className="p-1 rounded text-emerald-200 hover:text-white disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-xs sm:text-sm overflow-y-auto overscroll-contain flex-1">
          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-lg text-rose-900 font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* CAMPO 1: DNI / CIF (Primer campo obligatorio para desbloquear el formulario) */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-gray-800">
                1. DNI / CIF del Titular *
              </label>
              {isDniValid && !duplicateInCurrentCampaign && !historicalMatch && (
                <span className="text-[10px] text-emerald-700 font-bold bg-emerald-100 px-2 py-0.5 rounded flex items-center gap-1">
                  <Check className="w-3 h-3" />
                  <span>DNI Válido (Nuevo Titular)</span>
                </span>
              )}
            </div>

            <input
              ref={dniInputRef}
              type="text"
              value={dniCif}
              onChange={(e) => {
                setDniCif(e.target.value.toUpperCase());
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="EJ. 29871234A O B12345678"
              className={`w-full text-xs sm:text-sm px-3.5 py-2.5 border rounded-lg uppercase font-mono font-bold transition ${
                duplicateInCurrentCampaign
                  ? 'border-rose-500 bg-rose-50/70 text-rose-950 ring-2 ring-rose-400'
                  : !isDniValid && dniCif.trim().length > 0
                  ? 'border-amber-400 bg-amber-50/40 text-amber-950'
                  : isDniValid
                  ? 'border-emerald-500 bg-emerald-50/30 text-emerald-950'
                  : 'border-gray-300 bg-white'
              }`}
              required
            />

            {/* Guía si no hay DNI introducido */}
            {!owner && !dniCif.trim() && (
              <p className="text-[11px] text-gray-500 font-medium flex items-center gap-1">
                <span>ℹ️</span>
                <span>Introduzca un DNI o CIF con formato válido (ej. 12345678A) para habilitar el resto del formulario.</span>
              </p>
            )}

            {/* Aviso de letra de DNI incorrecta o formato incompleto */}
            {!owner && dniCif.trim().length > 0 && !isDniValid && (
              <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-900 text-xs space-y-1.5 animate-in fade-in">
                <div className="flex items-start gap-1.5 font-semibold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{dniValidation.message || 'Formato o letra de DNI/CIF no válido.'}</span>
                </div>
                {dniValidation.expectedLetter && (
                  <button
                    type="button"
                    onClick={() => {
                      const clean = dniCif.trim().toUpperCase().replace(/[-\s]/g, '');
                      if (/^[0-9]{8}$/.test(clean)) {
                        setDniCif(`${clean}${dniValidation.expectedLetter}`);
                      } else if (/^[0-9]{8}[A-Z]$/.test(clean)) {
                        setDniCif(`${clean.slice(0, 8)}${dniValidation.expectedLetter}`);
                      } else if (/^[XYZ][0-9]{7}[A-Z]$/.test(clean)) {
                        setDniCif(`${clean.slice(0, 8)}${dniValidation.expectedLetter}`);
                      } else if (/^[XYZ][0-9]{7}$/.test(clean)) {
                        setDniCif(`${clean}${dniValidation.expectedLetter}`);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 bg-amber-200 hover:bg-amber-300 text-amber-950 rounded transition cursor-pointer shadow-2xs"
                  >
                    <span>Asignar letra oficial correcta: <strong>{dniValidation.expectedLetter}</strong></span>
                  </button>
                )}
              </div>
            )}

            {/* Alerta si ya existe en esta campaña activa */}
            {duplicateInCurrentCampaign && (
              <div className="p-3 bg-rose-50 border-2 border-rose-400 rounded-lg text-rose-950 font-bold text-xs space-y-1 animate-in fade-in">
                <div className="flex items-center gap-1.5 text-rose-900 font-black">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>¡DNI YA REGISTRADO EN ESTA CAMPAÑA!</span>
                </div>
                <p className="text-[11px] text-rose-800 font-medium">
                  Ya existe un propietario registrado en la campaña <strong>{activeCampaign}</strong> con este mismo DNI a nombre de:
                </p>
                <div className="bg-white p-2 rounded border border-rose-300 font-black text-rose-950 uppercase text-xs">
                  {duplicateInCurrentCampaign.nombreCompleto} ({duplicateInCurrentCampaign.dniCif})
                </div>
              </div>
            )}

            {/* Alerta de ganadero histórico en otras campañas */}
            {!duplicateInCurrentCampaign && historicalMatch && (
              <div className="p-3 bg-emerald-100/80 border border-emerald-400 rounded-lg text-emerald-950 text-xs space-y-2 animate-in fade-in">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-black text-emerald-900">
                    <Check className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>GANADERO LOCALIZADO EN CAMPAÑAS ANTERIORES</span>
                  </div>
                  <span className="text-[10px] bg-emerald-200 text-emerald-900 font-bold px-2 py-0.5 rounded">
                    Campaña {historicalMatch.campana || 'Histórica'}
                  </span>
                </div>
                <div className="text-[11px] text-emerald-900 leading-snug">
                  Se ha reconocido a <strong>{historicalMatch.nombreCompleto}</strong>. Los datos de su ficha han sido cargados automáticamente.
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Nombre Completo *
            </label>
            <input
              type="text"
              value={nombreCompleto}
              disabled={!isFormUnlocked}
              onChange={(e) => {
                setNombreCompleto(e.target.value.toUpperCase());
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="EJ. JUAN PÉREZ GARCÍA"
              className={`w-full text-xs sm:text-sm px-3 py-2 border rounded-lg uppercase font-semibold transition placeholder:normal-case ${
                !isFormUnlocked
                  ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed opacity-60'
                  : 'bg-white border-gray-300 text-gray-900'
              }`}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Asociación de Pertenencia *
              </label>
              <select
                value={asociacion}
                required
                disabled={!isFormUnlocked}
                onChange={(e) => {
                  setAsociacion(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                className={`w-full text-xs sm:text-sm px-3 py-2 border rounded-lg font-medium focus:ring-2 focus:ring-emerald-500 transition ${
                  !isFormUnlocked
                    ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed opacity-60'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
              >
                <option value="">-- Seleccione una asociación --</option>
                {associations.map((a) => (
                  <option key={a.id} value={a.nombre}>
                    {a.nombre} (CIF: {a.cif})
                  </option>
                ))}
                {asociacion && !associations.some((a) => a.nombre === asociacion) && (
                  <option value={asociacion}>{asociacion} (Personalizada)</option>
                )}
              </select>
              {associations.length === 0 && (
                <p className="text-[11px] text-amber-700 font-medium mt-1">
                  No hay asociaciones registradas. Créela primero desde el botón ASOCIACIONES.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Teléfono</label>
              <input
                type="text"
                value={telefono}
                disabled={!isFormUnlocked}
                onChange={(e) => setTelefono(e.target.value.toUpperCase())}
                placeholder="600 00 00 00"
                className={`w-full text-xs sm:text-sm px-3 py-2 border rounded-lg uppercase transition placeholder:normal-case ${
                  !isFormUnlocked
                    ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed opacity-60'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Email</label>
              <input
                type="email"
                value={email}
                disabled={!isFormUnlocked}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="correo@ejemplo.es"
                className={`w-full text-xs sm:text-sm px-3 py-2 border rounded-lg transition ${
                  !isFormUnlocked
                    ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed opacity-60'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Dirección</label>
              <input
                type="text"
                value={direccion}
                disabled={!isFormUnlocked}
                onChange={(e) => setDireccion(e.target.value.toUpperCase())}
                placeholder="CALLE Y NÚMERO"
                className={`w-full text-xs sm:text-sm px-3 py-2 border rounded-lg uppercase transition placeholder:normal-case ${
                  !isFormUnlocked
                    ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed opacity-60'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Municipio</label>
              <input
                type="text"
                value={municipio}
                disabled={!isFormUnlocked}
                onChange={(e) => setMunicipio(e.target.value.toUpperCase())}
                placeholder="HINOJOS (HUELVA)"
                className={`w-full text-xs sm:text-sm px-3 py-2 border rounded-lg uppercase transition placeholder:normal-case ${
                  !isFormUnlocked
                    ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed opacity-60'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Código REGA</label>
              <input
                type="text"
                value={codigoRega}
                disabled={!isFormUnlocked}
                onChange={(e) => setCodigoRega(e.target.value.toUpperCase())}
                placeholder="ES2104..."
                className={`w-full text-xs sm:text-sm px-3 py-2 border rounded-lg uppercase font-mono transition placeholder:normal-case ${
                  !isFormUnlocked
                    ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed opacity-60'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">Notas / Observaciones</label>
            <textarea
              rows={2}
              value={notas}
              disabled={!isFormUnlocked}
              onChange={(e) => setNotas(e.target.value.toUpperCase())}
              placeholder="Historial, marcas o anotaciones relevantes del titular..."
              className={`w-full text-xs px-3 py-2 border rounded-lg uppercase transition placeholder:normal-case ${
                !isFormUnlocked
                  ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed opacity-60'
                  : 'bg-white border-gray-300 text-gray-900'
              }`}
            />
          </div>

          <div className="pt-3 border-t border-gray-200 flex items-center justify-between">
            <button
              type="button"
              onClick={handleSafeClose}
              disabled={isSaving}
              className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!isFormUnlocked || isSaving || Boolean(duplicateInCurrentCampaign)}
              className="flex items-center gap-1.5 px-4 py-2 bg-[#008744] hover:bg-[#00743a] text-white font-bold rounded-lg shadow-xs disabled:opacity-50 disabled:cursor-not-allowed transition"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Guardando...' : 'Guardar Propietario'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
