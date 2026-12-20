import React, { useEffect } from 'react';
import { AnimalType } from '../types/marisma';
import { PigganSpeciesDetectionResult } from '../utils/pigganDiff';
import { AlertTriangle, X, XCircle, ArrowRightLeft } from 'lucide-react';

interface PigganSpeciesWarningModalProps {
  isOpen: boolean;
  fileName: string;
  targetSpecies: AnimalType;
  detection: PigganSpeciesDetectionResult | null;
  onCancel: () => void;
  onContinueAnyway: () => void;
  onSwitchSpeciesAndAnalyze: (detectedSpecies: AnimalType) => void;
}

export const PigganSpeciesWarningModal: React.FC<PigganSpeciesWarningModalProps> = ({
  isOpen,
  fileName,
  targetSpecies,
  detection,
  onCancel,
  onContinueAnyway,
  onSwitchSpeciesAndAnalyze,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onCancel]);

  if (!isOpen || !detection) return null;

  const detected = detection.detected;
  const isOpposite = Boolean(detected && detected !== targetSpecies);
  const targetLabel = targetSpecies === 'BOVINO' ? 'BOVINO' : 'EQUINO';
  const detectedLabel = detected === 'BOVINO' ? 'BOVINO' : 'EQUINO';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border-2 border-red-300 max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="bg-red-700 text-white px-5 py-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-amber-200 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-extrabold leading-tight">
                {isOpposite
                  ? `Posible especie equivocada (${detectedLabel} en ${targetLabel})`
                  : `No se reconoce el formato de ${targetLabel}`}
              </h3>
              <p className="text-xs text-red-100 mt-0.5 break-all">{fileName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1 rounded-lg text-red-200 hover:text-white hover:bg-red-800 transition cursor-pointer shrink-0"
            title="Cancelar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 text-sm text-gray-800">
          {isOpposite ? (
            <p>
              Estás en la pestaña <strong>{targetLabel}</strong>, pero el archivo parece corresponder a un censo oficial de{' '}
              <strong className="text-red-700">{detectedLabel}</strong>.
            </p>
          ) : (
            <p>
              El documento leído no contiene las cabeceras ni patrones habituales de un listado PIGGAN de{' '}
              <strong>{targetLabel}</strong> (puede tratarse de otro archivo o de un formato nuevo).
            </p>
          )}

          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 font-semibold">
            ⚠️ Atención: si continúas procesando este PDF en la pestaña <strong>{targetLabel}</strong>, podrían generarse{' '}
            <strong>inconsistencias</strong> en los datos extraídos y en la comparativa del censo (además de consumir tokens de IA innecesariamente).
          </div>

          {detection.reasons.length > 0 && (
            <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-700 space-y-1">
              <div className="font-bold text-gray-800">
                Indicios detectados ({detectedLabel}):
              </div>
              <ul className="list-disc pl-5 space-y-0.5">
                {detection.reasons.map((r, idx) => (
                  <li key={idx}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Actions: Cancel is prominently emphasized */}
          <div className="pt-2 space-y-2.5">
            <button
              type="button"
              autoFocus
              onClick={onCancel}
              className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-extrabold shadow-md transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2"
            >
              <XCircle className="w-5 h-5" />
              <span>Cancelar subida (Recomendado)</span>
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {isOpposite && detected ? (
                <button
                  type="button"
                  onClick={() => onSwitchSpeciesAndAnalyze(detected)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold transition cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>Cambiar a {detectedLabel} y analizar</span>
                </button>
              ) : (
                <span />
              )}

              <button
                type="button"
                onClick={onContinueAnyway}
                className="px-3 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-600 hover:text-gray-900 text-xs font-semibold transition cursor-pointer"
              >
                Continuar igualmente
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
