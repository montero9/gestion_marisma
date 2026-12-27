import React, { useEffect } from 'react';
import { Loader2 } from 'lucide-react';

export function useBeforeUnloadGuard(isActive: boolean) {
  useEffect(() => {
    if (!isActive) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isActive]);
}

export const ModalBlockingOverlay: React.FC<{
  visible: boolean;
  title: string;
  tone?: 'emerald' | 'rose';
}> = ({ visible, title, tone = 'emerald' }) => {
  if (!visible) return null;
  const isRose = tone === 'rose';
  return (
    <div
      className="absolute inset-0 z-50 bg-white/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center select-none"
      aria-busy="true"
      role="status"
    >
      <div
        className={`bg-white border ${
          isRose ? 'border-rose-200' : 'border-emerald-200'
        } rounded-2xl shadow-xl px-6 py-5 max-w-sm space-y-3`}
      >
        <div
          className={`w-12 h-12 rounded-full ${
            isRose ? 'bg-rose-50 border-rose-200' : 'bg-emerald-50 border-emerald-200'
          } border flex items-center justify-center mx-auto`}
        >
          <Loader2
            className={`w-6 h-6 ${isRose ? 'text-rose-700' : 'text-emerald-700'} animate-spin`}
            aria-hidden="true"
          />
        </div>
        <p className="text-sm sm:text-base font-extrabold text-gray-900">{title}</p>
        <p className="text-xs text-gray-600 leading-relaxed">
          Por favor, espera unos segundos y no recargues ni cierres esta ventana hasta que se complete la operación.
        </p>
      </div>
    </div>
  );
};
