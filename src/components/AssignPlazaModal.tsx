import React, { useState, useMemo, useEffect } from 'react';
import { Animal, User } from '../types/marisma';
import {
  X,
  Check,
  Plus,
  AlertCircle,
  RotateCcw,
  Search,
  AlertTriangle,
  Users,
} from 'lucide-react';
import { dialogService } from '../services/dialogService';
import { acquireBodyScrollLock } from '../utils/scrollLock';
import { formatDateDDMMYY } from '../utils/dateUtils';

interface AssignPlazaModalProps {
  isOpen: boolean;
  onClose: () => void;
  vacantPlaza: Animal | null;
  allAnimals: Animal[];
  currentUser: User;
  onConfirmReentry: (
    vacantPlazaId: string,
    animalId: string,
    fecha: string,
    numeroGuia?: string,
    observaciones?: string
  ) => void;
  onOpenCreateNew: (vacantPlaza: Animal) => void;
}

export const AssignPlazaModal: React.FC<AssignPlazaModalProps> = ({
  isOpen,
  onClose,
  vacantPlaza,
  allAnimals,
  currentUser: _currentUser,
  onConfirmReentry,
  onOpenCreateNew,
}) => {
  const isTemporalExit = Boolean(
    vacantPlaza && !vacantPlaza.esPlazaVacante && vacantPlaza.estadoPresencia === 'FUERA'
  );

  const [mode, setMode] = useState<'SAME' | 'SELECT'>(isTemporalExit ? 'SAME' : 'SELECT');
  const [selectedAnimalId, setSelectedAnimalId] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [onlySameOwner, setOnlySameOwner] = useState(true);
  const [fecha, setFecha] = useState(new Date().toISOString().slice(0, 10));
  const [numeroGuia, setNumeroGuia] = useState('');
  const [observaciones, setObservaciones] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const releaseScrollLock = acquireBodyScrollLock();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const previousOccupant = useMemo(() => {
    if (!vacantPlaza) return null;
    if (isTemporalExit) return vacantPlaza;
    if (vacantPlaza.animalAnteriorId) {
      const found = allAnimals.find((a) => a.id === vacantPlaza.animalAnteriorId);
      if (found) return found;
    }
    // En Supabase, una salida con liberarPlaza=true marca esPlazaVacante=true en el propio registro del animal anterior
    if (vacantPlaza.identificacion1 && vacantPlaza.identificacion1.trim()) {
      return vacantPlaza;
    }
    return null;
  }, [vacantPlaza, isTemporalExit, allAnimals]);

  const baseCandidates = useMemo(() => {
    if (!vacantPlaza) return [];
    const list: Animal[] = [];
    const seenIds = new Set<string>();

    // Si es plaza libre por salida definitiva pero conservamos identidad del animal anterior, ofrecerlo primero
    if (!isTemporalExit && previousOccupant) {
      list.push(previousOccupant);
      seenIds.add(previousOccupant.id);
    }

    for (const a of allAnimals) {
      if (seenIds.has(a.id)) continue;
      if (a.id === vacantPlaza.id) continue;
      if (vacantPlaza.campana && a.campana && a.campana !== vacantPlaza.campana) continue;
      if (a.tipo !== vacantPlaza.tipo) continue;

      const hasRealIdentity = Boolean(
        (a.identificacion1 && a.identificacion1.trim()) ||
          (a.nombreAnimal &&
            a.nombreAnimal.trim() &&
            a.nombreAnimal.trim().toUpperCase() !== 'PLAZA VACANTE')
      );
      if (!hasRealIdentity) continue;

      // Disponibles: animales que no están actualmente DENTRO ocupando plaza activa
      const isAvailable = a.estadoPresencia !== 'DENTRO' || !a.plazaNumero;
      if (isAvailable) {
        list.push(a);
        seenIds.add(a.id);
      }
    }

    return list;
  }, [vacantPlaza, isTemporalExit, previousOccupant, allAnimals]);

  const ownerTargetUpper = (vacantPlaza?.propietario || '').trim().toUpperCase();

  const sameOwnerCount = useMemo(() => {
    if (!ownerTargetUpper) return 0;
    return baseCandidates.filter((a) => a.propietario.trim().toUpperCase() === ownerTargetUpper).length;
  }, [baseCandidates, ownerTargetUpper]);

  const filteredCandidates = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return baseCandidates.filter((a) => {
      if (onlySameOwner && sameOwnerCount > 0 && a.propietario.trim().toUpperCase() !== ownerTargetUpper) {
        return false;
      }
      if (!query) return true;
      return (
        (a.nombreAnimal || '').toLowerCase().includes(query) ||
        (a.identificacion1 || '').toLowerCase().includes(query) ||
        (a.identificacion2 || '').toLowerCase().includes(query) ||
        (a.propietario || '').toLowerCase().includes(query) ||
        (a.plazaNumero || '').toLowerCase().includes(query)
      );
    });
  }, [baseCandidates, onlySameOwner, sameOwnerCount, ownerTargetUpper, searchTerm]);

  useEffect(() => {
    if (!isOpen || !vacantPlaza) return;
    setMode(isTemporalExit ? 'SAME' : 'SELECT');
    setSearchTerm('');
    setOnlySameOwner(sameOwnerCount > 0);
    setFecha(new Date().toISOString().slice(0, 10));
    setNumeroGuia('');
    setObservaciones('');
    setSelectedAnimalId(baseCandidates[0]?.id || '');
  }, [isOpen, vacantPlaza?.id, isTemporalExit, sameOwnerCount, baseCandidates.length]);

  useEffect(() => {
    if (filteredCandidates.length > 0 && !filteredCandidates.some((c) => c.id === selectedAnimalId)) {
      setSelectedAnimalId(filteredCandidates[0].id);
    }
  }, [filteredCandidates, selectedAnimalId]);

  if (!isOpen || !vacantPlaza) return null;

  const selectedAnimal = baseCandidates.find((a) => a.id === selectedAnimalId) || null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'SAME') {
      onConfirmReentry(
        vacantPlaza.id,
        vacantPlaza.id,
        fecha,
        numeroGuia.trim(),
        observaciones.trim()
      );
      onClose();
      return;
    }

    if (!selectedAnimal) {
      dialogService.showWarning(
        'Por favor selecciona un animal del censo para ocupar la plaza.',
        'Selección Requerida'
      );
      return;
    }

    onConfirmReentry(
      vacantPlaza.id,
      selectedAnimal.id,
      fecha,
      numeroGuia.trim(),
      observaciones.trim()
    );
    onClose();
  };

  const occupantLabel =
    vacantPlaza.tipo === 'BOVINO'
      ? `Crotal ${vacantPlaza.identificacion1 || 'S/N'}`
      : vacantPlaza.nombreAnimal || vacantPlaza.identificacion1 || 'Sin nombre';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="assign-plaza-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-gray-200 animate-in fade-in zoom-in-95">
        {/* Header */}
        <div className="bg-[#0b5333] text-white px-5 py-4 flex items-center justify-between shrink-0">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="bg-amber-400 text-amber-950 font-black font-mono text-xs px-2 py-0.5 rounded">
                PLAZA {vacantPlaza.plazaNumero}
              </span>
              <span
                className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${
                  isTemporalExit
                    ? 'bg-amber-900/60 text-amber-200 border border-amber-400/40'
                    : 'bg-rose-900/60 text-rose-200 border border-rose-400/40'
                }`}
              >
                {isTemporalExit ? 'Salida Temporal' : 'Plaza Libre (Salida Definitiva)'}
              </span>
              <h2 id="assign-plaza-modal-title" className="text-base font-bold">
                Reocupar Plaza
              </h2>
            </div>
            <p className="text-xs text-emerald-200 mt-1">
              Titular: <strong className="text-white">{vacantPlaza.propietario}</strong> · Campaña{' '}
              {vacantPlaza.campana}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1 rounded text-emerald-200 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4 text-xs sm:text-sm overflow-y-auto overscroll-contain flex-1">
          {/* Explicación contextual según tipo de salida */}
          {isTemporalExit ? (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-xs text-amber-950">
              <RotateCcw className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  Plaza dejada libre temporalmente el{' '}
                  {formatDateDDMMYY(vacantPlaza.fechaSalidaMarisma || vacantPlaza.fechaUltimaRevision)}
                </p>
                <p className="text-amber-900 mt-0.5">
                  El titular anterior de esta plaza es <strong>{occupantLabel}</strong> (
                  {vacantPlaza.tipo === 'BOVINO' ? 'Crotal' : 'Chip'}:{' '}
                  <span className="font-mono">{vacantPlaza.identificacion1 || 'S/N'}</span>). Indica si
                  regresa el mismo animal o si la ocupará otro ejemplar.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-3.5 bg-rose-50/70 border border-rose-200 rounded-xl flex items-start gap-2.5 text-xs text-rose-950">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  Plaza libre por salida definitiva
                  {vacantPlaza.fechaSalidaMarisma
                    ? ` (${formatDateDDMMYY(vacantPlaza.fechaSalidaMarisma)})`
                    : ''}
                </p>
                <p className="text-rose-900 mt-0.5">
                  Selecciona si la plaza <strong>{vacantPlaza.plazaNumero}</strong> va a ser ocupada
                  por un animal ya existente en el censo o si vas a registrar un animal nuevo. No se
                  duplicará el número de plaza.
                </p>
              </div>
            </div>
          )}

          {/* Opciones de Reocupación */}
          <div className={`grid gap-2.5 ${isTemporalExit ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'}`}>
            {isTemporalExit && (
              <button
                type="button"
                onClick={() => setMode('SAME')}
                className={`p-3 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                  mode === 'SAME'
                    ? 'border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-500/20 text-gray-900'
                    : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
              >
                <div className="flex items-center gap-1.5 mb-1">
                  <RotateCcw className="w-3.5 h-3.5 text-emerald-700" />
                  <span className="text-xs font-bold text-gray-900">Mismo animal</span>
                </div>
                <span className="text-[11px] text-gray-600 leading-tight">
                  Reingresa <strong>{occupantLabel}</strong> en su plaza
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMode('SELECT')}
              className={`p-3 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                mode === 'SELECT'
                  ? 'border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-500/20 text-gray-900'
                  : 'border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                <Users className="w-3.5 h-3.5 text-emerald-700" />
                <span className="text-xs font-bold text-gray-900">
                  {isTemporalExit ? 'Otro animal del censo' : 'Animal del censo'}
                </span>
              </div>
              <span className="text-[11px] text-gray-600 leading-tight">
                Asignar un ejemplar registrado fuera de marisma ({baseCandidates.length} disponibles)
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCreateNew(vacantPlaza);
              }}
              className="p-3 rounded-xl border text-left transition border-gray-200 hover:border-emerald-600 hover:bg-emerald-50/40 flex flex-col justify-between cursor-pointer"
            >
              <div className="flex items-center gap-1.5 mb-1">
                <Plus className="w-3.5 h-3.5 text-emerald-700" />
                <span className="text-xs font-bold text-gray-900">Crear animal nuevo</span>
              </div>
              <span className="text-[11px] text-gray-600 leading-tight">
                Dar de alta un animal nuevo directamente en la plaza {vacantPlaza.plazaNumero}
              </span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 pt-1">
            {mode === 'SAME' && isTemporalExit && (
              <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-xl flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-emerald-950">{occupantLabel}</div>
                  <div className="text-[11px] text-emerald-800 font-mono">
                    {vacantPlaza.tipo === 'BOVINO' ? 'Crotal' : 'Microchip'}:{' '}
                    {vacantPlaza.identificacion1 || 'S/N'} · Capa: {vacantPlaza.capa || '-'}
                  </div>
                </div>
                <span className="text-[11px] font-bold bg-emerald-600 text-white px-2.5 py-1 rounded-full shrink-0">
                  Reingreso directo
                </span>
              </div>
            )}

            {mode === 'SELECT' && (
              <div className="space-y-2.5">
                {isTemporalExit && (
                  <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-[11px] text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Al reasignar la plaza {vacantPlaza.plazaNumero} a otro animal,{' '}
                      <strong>{occupantLabel}</strong> dejará de ocupar esta plaza en el censo de la
                      campaña actual.
                    </span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="text-xs font-bold text-gray-700">
                    Selecciona el animal del censo para ocupar {vacantPlaza.plazaNumero} *
                  </label>
                  {baseCandidates.length > 0 && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-gray-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={onlySameOwner}
                        onChange={(e) => setOnlySameOwner(e.target.checked)}
                        className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>Solo de este ganadero ({sameOwnerCount})</span>
                    </label>
                  )}
                </div>

                {baseCandidates.length > 0 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Buscar por nombre, microchip/crotal, plaza o propietario..."
                      className="w-full text-xs pl-8 pr-3 py-2 border border-gray-300 rounded-lg bg-white"
                    />
                  </div>
                )}

                {filteredCandidates.length === 0 ? (
                  <div className="bg-amber-50 border border-amber-200 p-3.5 rounded-xl text-xs text-amber-800 space-y-1.5">
                    <p className="font-bold flex items-center gap-1">
                      <AlertCircle className="w-4 h-4 text-amber-600" />
                      {onlySameOwner && baseCandidates.length > 0
                        ? 'No hay más animales de este ganadero disponibles fuera de la marisma.'
                        : 'No hay animales disponibles fuera de la marisma que coincidan.'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {onlySameOwner && baseCandidates.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setOnlySameOwner(false)}
                          className="text-xs font-bold text-emerald-700 underline cursor-pointer"
                        >
                          Ver animales de otros ganaderos ({baseCandidates.length})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenCreateNew(vacantPlaza);
                        }}
                        className="text-xs font-bold text-amber-900 underline cursor-pointer"
                      >
                        O crear un animal nuevo
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {filteredCandidates.map((candidate) => {
                      const isSelected = candidate.id === selectedAnimalId;
                      const isPreviousOccupant =
                        !isTemporalExit && previousOccupant && candidate.id === previousOccupant.id;
                      const displayName =
                        candidate.tipo === 'BOVINO'
                          ? `Bovino · Crotal ${candidate.identificacion1 || 'S/N'}`
                          : candidate.nombreAnimal || candidate.identificacion1 || 'Sin nombre';
                      return (
                        <div
                          key={candidate.id}
                          onClick={() => setSelectedAnimalId(candidate.id)}
                          className={`p-3 rounded-xl border cursor-pointer transition flex items-center justify-between gap-2 ${
                            isSelected
                              ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/20'
                              : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-full bg-emerald-800 text-white font-black text-xs flex items-center justify-center shrink-0">
                              {candidate.tipo === 'EQUINO' ? '🐎' : '🐂'}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <h4 className="font-bold text-gray-900 text-xs sm:text-sm truncate">
                                  {displayName}
                                </h4>
                                <span className="text-[10px] bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded font-mono">
                                  {candidate.sexo === 'H' ? 'Hembra' : 'Macho'}
                                </span>
                                {isPreviousOccupant && (
                                  <span className="text-[10px] bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.5 rounded-full font-bold">
                                    Animal anterior de esta plaza
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-gray-500 font-mono truncate">
                                {candidate.tipo === 'BOVINO' ? 'Crotal' : 'Microchip'}:{' '}
                                {candidate.identificacion1 || 'S/N'} · Capa: {candidate.capa || '-'} ·
                                Titular: {candidate.propietario}
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span
                              className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${
                                isSelected
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-gray-100 text-gray-600'
                              }`}
                            >
                              {isSelected ? 'Seleccionado' : 'Elegir'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {(mode === 'SAME' || (mode === 'SELECT' && selectedAnimal)) && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Fecha de Entrada / Reincorporación *
                    </label>
                    <input
                      type="date"
                      value={fecha}
                      onChange={(e) => setFecha(e.target.value)}
                      className="w-full text-xs sm:text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Nº Guía / Pase de Entrada
                    </label>
                    <input
                      type="text"
                      value={numeroGuia}
                      onChange={(e) => setNumeroGuia(e.target.value.toUpperCase())}
                      placeholder="EJ. GUIA-2026-REING-001"
                      className="w-full text-xs sm:text-sm px-3 py-2 border border-gray-300 rounded-lg font-mono bg-white uppercase placeholder:normal-case"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Observaciones de Reincorporación
                  </label>
                  <textarea
                    rows={2}
                    value={observaciones}
                    onChange={(e) => setObservaciones(e.target.value.toUpperCase())}
                    placeholder="EJ. REINCORPORACIÓN A LA PLAZA..."
                    className="w-full text-xs px-3 py-2 border border-gray-300 rounded-lg uppercase placeholder:normal-case"
                  />
                </div>

                <div className="pt-3 border-t border-gray-200 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="flex items-center gap-1.5 px-4 py-2 bg-[#008744] hover:bg-[#00743a] text-white text-xs sm:text-sm font-bold rounded-lg shadow-xs transition cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {mode === 'SAME'
                        ? `Reingresar mismo animal en ${vacantPlaza.plazaNumero}`
                        : `Confirmar Reocupación en Plaza ${vacantPlaza.plazaNumero}`}
                    </span>
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
