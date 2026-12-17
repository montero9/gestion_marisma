import React, { useState, useMemo, useEffect } from 'react';
import { Animal, AnimalType, Movement, Owner } from '../types/marisma';
import {
  X,
  ArrowUpDown,
  AlertTriangle,
  AlertCircle,
  Check,
  ArrowRight,
  PlusCircle,
  MinusCircle,
} from 'lucide-react';
import { acquireBodyScrollLock } from '../utils/scrollLock';
import { dialogService } from '../services/dialogService';
import { formatPlazaCode, parsePlazaCode } from '../constants/capas';
import { OwnerSearchSelect } from './OwnerSearchSelect';

export interface ReorderPlazasPayload {
  mode: 'OPEN' | 'CLOSE';
  campana: string;
  tipo: AnimalType;
  prefix: 'HI' | 'HIN';
  targetNumber: number;
  propietario?: string;
  reserveSlot: boolean;
  stopAtNumber?: number | null;
  openCreateAfter?: boolean;
}

interface ReorderPlazasModalProps {
  isOpen: boolean;
  onClose: () => void;
  tipo: AnimalType;
  activeCampaign: string;
  campaignAnimals: Animal[];
  owners: Owner[];
  movements?: Movement[];
  onConfirmReorder: (payload: ReorderPlazasPayload) => Promise<void>;
}

export const ReorderPlazasModal: React.FC<ReorderPlazasModalProps> = ({
  isOpen,
  onClose,
  tipo,
  activeCampaign,
  campaignAnimals,
  owners,
  movements = [],
  onConfirmReorder,
}) => {
  const defaultPrefix: 'HI' | 'HIN' = tipo === 'BOVINO' ? 'HIN' : 'HI';

  const [mode, setMode] = useState<'OPEN' | 'CLOSE'>('OPEN');
  const [targetNumber, setTargetNumber] = useState<number>(1);
  const [openAction, setOpenAction] = useState<'RESERVE' | 'CREATE'>('RESERVE');
  const [propietario, setPropietario] = useState<string>('');
  const [isOwnerDropdownOpen, setIsOwnerDropdownOpen] = useState(false);
  const [stopAtFirstVacant, setStopAtFirstVacant] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const releaseScrollLock = acquireBodyScrollLock();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, isSubmitting]);

  const campaignOwners = useMemo(() => {
    const list = owners.filter((o) => !o.campana || o.campana === activeCampaign);
    const uniqueMap = new Map<string, Owner>();
    list.forEach((o) => {
      const key = (o.dniCif || o.nombreCompleto).trim().toUpperCase();
      if (!uniqueMap.has(key)) uniqueMap.set(key, o);
    });
    return Array.from(uniqueMap.values()).sort((a, b) =>
      a.nombreCompleto.localeCompare(b.nombreCompleto, 'es', { sensitivity: 'base' })
    );
  }, [owners, activeCampaign]);

  const parsedEntries = useMemo(() => {
    return campaignAnimals
      .map((animal) => ({
        animal,
        parsed: parsePlazaCode(animal.plazaNumero),
      }))
      .filter(
        (item): item is { animal: Animal; parsed: { prefix: string; num: number; padLen: number } } =>
          Boolean(item.parsed && item.parsed.prefix === defaultPrefix)
      )
      .sort((a, b) => a.parsed.num - b.parsed.num);
  }, [campaignAnimals, defaultPrefix]);

  const maxPadLen = useMemo(
    () => parsedEntries.reduce((acc, x) => Math.max(acc, x.parsed.padLen), 3),
    [parsedEntries]
  );

  // Detectar huecos faltantes en la secuencia o plazas "Libre" para facilitar "Cerrar Hueco (-1)"
  const detectedCloseCandidates = useMemo(() => {
    if (parsedEntries.length === 0) return [];
    const byNum = new Map<number, Animal>();
    let maxNum = 0;
    for (const item of parsedEntries) {
      byNum.set(item.parsed.num, item.animal);
      if (item.parsed.num > maxNum) maxNum = item.parsed.num;
    }
    const candidates: Array<{ num: number; code: string; reason: 'VACIO' | 'LIBRE' }> = [];
    for (let n = 1; n < maxNum; n++) {
      const existing = byNum.get(n);
      if (!existing) {
        candidates.push({ num: n, code: formatPlazaCode(defaultPrefix, n, maxPadLen), reason: 'VACIO' });
      } else if (existing.esPlazaVacante || existing.estadoPresencia === 'PLAZA_VACANTE') {
        candidates.push({ num: n, code: formatPlazaCode(defaultPrefix, n, maxPadLen), reason: 'LIBRE' });
      }
    }
    return candidates;
  }, [parsedEntries, defaultPrefix, maxPadLen]);

  useEffect(() => {
    if (!isOpen) return;
    setMode('OPEN');
    setOpenAction('RESERVE');
    setPropietario('');
    setIsOwnerDropdownOpen(false);
    setStopAtFirstVacant(false);
    setIsSubmitting(false);
    const firstEntry = parsedEntries[0];
    setTargetNumber(firstEntry ? firstEntry.parsed.num : 1);
  }, [isOpen]);

  // Siguiente plaza "Libre" posterior a targetNumber (solo para mode OPEN)
  const firstVacantAfterTarget = useMemo(() => {
    if (mode !== 'OPEN') return null;
    return (
      parsedEntries.find(
        (x) =>
          x.parsed.num > targetNumber &&
          (x.animal.esPlazaVacante || x.animal.estadoPresencia === 'PLAZA_VACANTE')
      ) || null
    );
  }, [mode, parsedEntries, targetNumber]);

  const stopAtNumber =
    mode === 'OPEN' && stopAtFirstVacant && firstVacantAfterTarget
      ? firstVacantAfterTarget.parsed.num
      : null;

  const targetEntry = useMemo(
    () => parsedEntries.find((x) => x.parsed.num === targetNumber) || null,
    [parsedEntries, targetNumber]
  );

  const isCloseBlockedByOccupied = Boolean(
    mode === 'CLOSE' &&
      targetEntry &&
      !targetEntry.animal.esPlazaVacante &&
      targetEntry.animal.estadoPresencia !== 'PLAZA_VACANTE'
  );

  const previewShifts = useMemo(() => {
    if (mode === 'OPEN') {
      return parsedEntries
        .filter((x) => x.parsed.num >= targetNumber && (stopAtNumber === null || x.parsed.num < stopAtNumber))
        .map((x) => ({
          animal: x.animal,
          from: formatPlazaCode(defaultPrefix, x.parsed.num, x.parsed.padLen),
          to: formatPlazaCode(defaultPrefix, x.parsed.num + 1, x.parsed.padLen),
        }));
    }
    return parsedEntries
      .filter((x) => x.parsed.num > targetNumber)
      .map((x) => ({
        animal: x.animal,
        from: formatPlazaCode(defaultPrefix, x.parsed.num, x.parsed.padLen),
        to: formatPlazaCode(defaultPrefix, x.parsed.num - 1, x.parsed.padLen),
      }));
  }, [mode, parsedEntries, targetNumber, stopAtNumber, defaultPrefix]);

  const affectedWithMovementsCount = useMemo(() => {
    if (movements.length === 0 || previewShifts.length === 0) return 0;
    const affectedIds = new Set(previewShifts.map((s) => s.animal.id));
    const movedIds = new Set(
      movements.filter((m) => affectedIds.has(m.animalId)).map((m) => m.animalId)
    );
    return movedIds.size;
  }, [movements, previewShifts]);

  if (!isOpen) return null;

  const targetCode = formatPlazaCode(defaultPrefix, targetNumber || 1, maxPadLen);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!targetNumber || targetNumber < 1) {
      dialogService.showWarning('Introduce un número de plaza válido mayor o igual a 1.', 'Número Inválido');
      return;
    }

    if (mode === 'OPEN') {
      if (openAction === 'RESERVE' && !propietario.trim()) {
        dialogService.showWarning(
          'Selecciona un propietario oficial para la plaza reservada.',
          'Propietario Obligatorio'
        );
        return;
      }
      const matchedOwner = propietario.trim()
        ? campaignOwners.find(
            (o) => o.nombreCompleto.trim().toUpperCase() === propietario.trim().toUpperCase()
          )
        : null;
      if (openAction === 'RESERVE' && !matchedOwner) {
        dialogService.showWarning(
          'El propietario debe estar dado de alta en la aplicación.',
          'Propietario No Válido'
        );
        return;
      }

      const confirmed = await dialogService.confirm({
        title: `Confirmar Abrir Hueco en ${targetCode}`,
        type: 'warning',
        message:
          `Se va a abrir hueco en ${targetCode} desplazando ${previewShifts.length} ${
            previewShifts.length === 1 ? 'plaza' : 'plazas'
          } correlativamente (+1).` +
          (affectedWithMovementsCount > 0
            ? `\n\nAviso: ${affectedWithMovementsCount} animal(es) afectados tienen movimientos registrados en el histórico (los movimientos pasados conservarán la plaza histórica que tenían en su fecha).`
            : '') +
          `\n\n¿Deseas continuar?`,
        confirmText: `Sí, abrir hueco en ${targetCode}`,
        cancelText: 'Cancelar',
      });
      if (!confirmed) return;

      try {
        setIsSubmitting(true);
        await onConfirmReorder({
          mode: 'OPEN',
          campana: activeCampaign,
          tipo,
          prefix: defaultPrefix,
          targetNumber,
          propietario: matchedOwner?.nombreCompleto || propietario.trim().toUpperCase(),
          reserveSlot: openAction === 'RESERVE',
          stopAtNumber,
          openCreateAfter: openAction === 'CREATE',
        });
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Mode CLOSE
    if (isCloseBlockedByOccupied) {
      dialogService.showWarning(
        `La plaza ${targetCode} está ocupada por un animal activo. Elimínalo o muévelo antes de cerrar ese hueco.`,
        'Plaza Ocupada'
      );
      return;
    }
    if (previewShifts.length === 0) {
      dialogService.showWarning(
        `No hay plazas posteriores a ${targetCode} para desplazar hacia atrás.`,
        'Sin Plazas Posteriores'
      );
      return;
    }

    const confirmed = await dialogService.confirm({
      title: `Confirmar Cerrar Hueco en ${targetCode}`,
      type: 'warning',
      message:
        `Se cerrará el hueco ${targetCode} desplazando ${previewShifts.length} ${
          previewShifts.length === 1 ? 'plaza posterior' : 'plazas posteriores'
        } hacia atrás (-1).` +
        (targetEntry ? `\n\nSe retirará el registro Libre que ocupaba ${targetCode}.` : '') +
        `\n\n¿Deseas continuar?`,
      confirmText: `Sí, cerrar hueco ${targetCode}`,
      cancelText: 'Cancelar',
    });
    if (!confirmed) return;

    try {
      setIsSubmitting(true);
      await onConfirmReorder({
        mode: 'CLOSE',
        campana: activeCampaign,
        tipo,
        prefix: defaultPrefix,
        targetNumber,
        reserveSlot: false,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reorder-plazas-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-gray-200 animate-in fade-in zoom-in-95">
        {/* Header */}
        <div className="bg-[#0b5333] text-white px-5 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <ArrowUpDown className="w-5 h-5 text-emerald-300 shrink-0" />
            <div>
              <h2 id="reorder-plazas-title" className="text-base sm:text-lg font-bold">
                Reordenar Plazas
              </h2>
              <p className="text-xs text-emerald-200">
                {tipo === 'EQUINO' ? 'Equinos' : 'Bovinos'} · Prefijo {defaultPrefix} · Campaña{' '}
                {activeCampaign}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1.5 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Selector de 2 pestañas cortas */}
        <div className="grid grid-cols-2 gap-2 p-4 bg-gray-50 border-b border-gray-200 shrink-0">
          <button
            type="button"
            onClick={() => setMode('OPEN')}
            className={`p-3 rounded-xl border text-left transition cursor-pointer ${
              mode === 'OPEN'
                ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/20'
                : 'border-gray-200 bg-white hover:bg-gray-50'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-gray-900">
              <PlusCircle className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Abrir Hueco (+1)</span>
            </div>
            <p className="text-[11px] text-gray-600 mt-0.5 leading-snug">
              Desplaza desde esa plaza hacia delante (ej. 42 → 43, 43 → 44…)
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('CLOSE');
              if (detectedCloseCandidates.length > 0) {
                setTargetNumber(detectedCloseCandidates[0].num);
              }
            }}
            className={`p-3 rounded-xl border text-left transition cursor-pointer ${
              mode === 'CLOSE'
                ? 'border-amber-600 bg-amber-50 ring-2 ring-amber-500/20'
                : 'border-gray-200 bg-white hover:bg-gray-50'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-gray-900">
              <MinusCircle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>Cerrar Hueco (-1)</span>
            </div>
            <p className="text-[11px] text-gray-600 mt-0.5 leading-snug">
              Tapa el hueco bajando los siguientes números (ej. 43 → 42, 44 → 43…)
            </p>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto overscroll-contain flex-1 text-xs sm:text-sm">
          {/* Selección de número */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                {mode === 'OPEN'
                  ? `Nº de plaza donde abrir el hueco (${defaultPrefix}...) *`
                  : `Nº del hueco vacío o Libre a cerrar (${defaultPrefix}...) *`}
              </label>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-2 bg-gray-100 border border-gray-300 rounded-lg font-mono font-bold text-gray-700 text-xs">
                  {defaultPrefix}
                </span>
                <input
                  type="number"
                  min={1}
                  value={targetNumber}
                  onChange={(e) => setTargetNumber(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-28 text-sm font-mono font-bold px-3 py-2 border border-gray-300 rounded-lg bg-white"
                  required
                />
                <span className="text-xs font-mono font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-lg">
                  {targetCode}
                </span>
              </div>
            </div>

            {mode === 'CLOSE' && detectedCloseCandidates.length > 0 && (
              <div>
                <span className="block text-[11px] font-bold text-gray-600 mb-1">
                  Huecos detectados ({detectedCloseCandidates.length}):
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-16 overflow-y-auto">
                  {detectedCloseCandidates.slice(0, 12).map((c) => (
                    <button
                      key={c.num}
                      type="button"
                      onClick={() => setTargetNumber(c.num)}
                      className={`px-2 py-1 rounded text-[11px] font-mono font-bold border transition cursor-pointer ${
                        targetNumber === c.num
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white text-gray-700 border-gray-300 hover:bg-amber-50'
                      }`}
                    >
                      {c.code} ({c.reason === 'LIBRE' ? 'Libre' : 'Salto'})
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {mode === 'OPEN' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setOpenAction('RESERVE')}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    openAction === 'RESERVE'
                      ? 'border-emerald-600 bg-emerald-50/70'
                      : 'border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  <div className="text-xs font-bold text-gray-900">Dejar {targetCode} como Libre</div>
                  <div className="text-[11px] text-gray-600 mt-0.5">
                    Reserva la plaza {targetCode} para rellenarla más tarde
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setOpenAction('CREATE')}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    openAction === 'CREATE'
                      ? 'border-emerald-600 bg-emerald-50/70'
                      : 'border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  <div className="text-xs font-bold text-gray-900">Meter animal nuevo ahora</div>
                  <div className="text-[11px] text-gray-600 mt-0.5">
                    Tras abrir hueco, abre el alta directamente en {targetCode}
                  </div>
                </button>
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                <label className="block text-xs font-bold text-gray-700">
                  Propietario para la plaza {targetCode} {openAction === 'RESERVE' ? '*' : '(opcional para pre-rellenar)'}
                </label>
                <OwnerSearchSelect
                  owners={campaignOwners}
                  value={propietario}
                  campana={activeCampaign}
                  isOpen={isOwnerDropdownOpen}
                  onOpenChange={setIsOwnerDropdownOpen}
                  onSelect={setPropietario}
                />
              </div>

              {firstVacantAfterTarget && (
                <label className="flex items-start gap-2 p-3 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-blue-950 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={stopAtFirstVacant}
                    onChange={(e) => setStopAtFirstVacant(e.target.checked)}
                    className="mt-0.5 rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    <strong>Detener en la siguiente plaza Libre ({firstVacantAfterTarget.animal.plazaNumero}):</strong>{' '}
                    absorbe ese hueco libre en lugar de desplazar hasta el final del listado.
                  </span>
                </label>
              )}
            </>
          )}

          {isCloseBlockedByOccupied && targetEntry && (
            <div className="p-3.5 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">La plaza {targetCode} no está vacía</p>
                <p className="mt-0.5">
                  Está ocupada por <strong>{targetEntry.animal.nombreAnimal || targetEntry.animal.identificacion1 || 'un animal activo'}</strong> ({targetEntry.animal.propietario}). Solo se puede cerrar una plaza que esté vacía o marcada como Libre.
                </p>
              </div>
            </div>
          )}

          {affectedWithMovementsCount > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                <strong>Aviso histórico:</strong> {affectedWithMovementsCount}{' '}
                {affectedWithMovementsCount === 1 ? 'ejemplar afectado tiene' : 'ejemplares afectados tienen'}{' '}
                movimientos registrados previamente. Sus movimientos pasados conservarán la plaza original que
                tenían en aquella fecha.
              </span>
            </div>
          )}

          {/* Vista previa exacta */}
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="bg-gray-100 px-3.5 py-2 border-b border-gray-200 flex items-center justify-between">
              <span className="text-xs font-bold text-gray-800">
                Vista previa del cambio ({previewShifts.length}{' '}
                {previewShifts.length === 1 ? 'plaza afectada' : 'plazas afectadas'})
              </span>
              {mode === 'OPEN' && (
                <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
                  Hueco nuevo: {targetCode}
                </span>
              )}
            </div>

            {previewShifts.length === 0 ? (
              <div className="p-4 text-xs text-gray-500 text-center">
                {mode === 'OPEN'
                  ? `No hay plazas desde ${targetCode} en adelante que desplazar; ${targetCode} quedará disponible directamente.`
                  : `No hay ninguna plaza posterior a ${targetCode} para bajar.`}
              </div>
            ) : (
              <div className="max-h-44 overflow-y-auto divide-y divide-gray-100 bg-white">
                {previewShifts.map((item) => (
                  <div
                    key={item.animal.id}
                    className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold text-gray-700 bg-gray-100 px-2 py-0.5 rounded">
                        {item.from}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="font-mono font-bold text-emerald-900 bg-emerald-100 px-2 py-0.5 rounded">
                        {item.to}
                      </span>
                    </div>
                    <div className="truncate text-right text-gray-700">
                      <span className="font-semibold">
                        {item.animal.esPlazaVacante
                          ? '(Plaza Libre)'
                          : item.animal.nombreAnimal || item.animal.identificacion1 || '-'}
                      </span>{' '}
                      <span className="text-gray-400">· {item.animal.propietario}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-gray-200 flex items-center justify-between">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-gray-600 hover:text-gray-900 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={
                isSubmitting ||
                isCloseBlockedByOccupied ||
                (mode === 'CLOSE' && previewShifts.length === 0)
              }
              className="flex items-center gap-1.5 px-5 py-2 bg-[#008744] hover:bg-[#00743a] disabled:bg-gray-300 disabled:text-gray-500 text-white text-xs sm:text-sm font-bold rounded-lg shadow-xs transition cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>
                {isSubmitting
                  ? 'Aplicando reordenación...'
                  : mode === 'OPEN'
                  ? `Abrir Hueco en ${targetCode}`
                  : `Cerrar Hueco ${targetCode}`}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
