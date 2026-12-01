/**
 * Gestor centralizado de bloqueo de scroll para modales mediante contador de referencias.
 * Evita que modales superpuestos, anidados o re-renderizados dejen `overflow: hidden`
 * bloqueado permanentemente en `document.body`.
 */
let lockCount = 0;
let initialOverflow: string | null = null;

export function acquireBodyScrollLock(): () => void {
  if (typeof document === 'undefined') return () => {};

  if (lockCount === 0) {
    initialOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  lockCount += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = initialOverflow ?? '';
      initialOverflow = null;
    }
  };
}
