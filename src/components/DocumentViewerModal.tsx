import React, { useState, useEffect } from 'react';
import {
  X,
  Download,
  Printer,
  FileText,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  RotateCw,
  AlertCircle,
  Eye,
  Loader2,
} from 'lucide-react';
import { apiClient } from '../services/apiClient';
import { formatDateDDMMYYYY } from '../utils/dateUtils';
import { acquireBodyScrollLock } from '../utils/scrollLock';

export interface DocumentToView {
  nombre: string;
  url?: string;
  fileData?: string;
  tipo?: string;
  fechaSubida?: string;
  tamano?: string;
}

interface DocumentViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  document: DocumentToView | null;
}

const SAFE_INLINE_DATA_RE = /^data:(application\/pdf|image\/(png|jpeg|jpg|webp));base64,[A-Za-z0-9+/=]+$/i;
const SAFE_INTERNAL_DOC_PATH_RE = /^\/uploads\/documents\/[a-zA-Z0-9._-]+$/;

function isSafeViewerUrl(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:')) return true;
  if (SAFE_INLINE_DATA_RE.test(trimmed)) return true;
  const cleanPath = trimmed.split('?')[0];
  return !cleanPath.includes('..') && SAFE_INTERNAL_DOC_PATH_RE.test(cleanPath);
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = dataUrl.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const binary = window.atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export const DocumentViewerModal: React.FC<DocumentViewerModalProps> = ({
  isOpen,
  onClose,
  document: doc,
}) => {
  const [zoom, setZoom] = useState<number>(100);
  const [rotation, setRotation] = useState<number>(0);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Bloquear scroll de fondo mientras esté abierto
  useEffect(() => {
    if (!isOpen) return;
    const releaseScrollLock = acquireBodyScrollLock();
    setZoom(100);
    setRotation(0);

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

  // Carga segura y local en memoria (Blob) para evitar bloqueos de orígenes / iframe
  useEffect(() => {
    if (!isOpen || !doc) {
      setBlobUrl(null);
      setIsLoading(false);
      setLoadError(null);
      return;
    }

    let active = true;
    let createdUrl: string | null = null;

    if (doc.fileData) {
      if (!SAFE_INLINE_DATA_RE.test(doc.fileData.trim())) {
        setBlobUrl(null);
        setLoadError('Formato de documento no permitido por seguridad.');
        setIsLoading(false);
        return;
      }
      // Convertir PDFs/imágenes inline a Blob URL para evitar depender de data: en frame-src
      if (doc.fileData.trim().toLowerCase().startsWith('data:application/pdf')) {
        const pdfBlob = dataUrlToBlob(doc.fileData.trim());
        if (pdfBlob) {
          createdUrl = URL.createObjectURL(pdfBlob);
          setBlobUrl(createdUrl);
          setIsLoading(false);
          setLoadError(null);
          return () => {
            if (createdUrl) URL.revokeObjectURL(createdUrl);
          };
        }
      }
      setBlobUrl(doc.fileData.trim());
      setIsLoading(false);
      setLoadError(null);
      return;
    }

    if (doc.url) {
      setIsLoading(true);
      setLoadError(null);

      apiClient
        .fetchDocumentBlob(doc.url)
        .then(({ blob }) => {
          const isPdfFile =
            (doc.nombre || '').toLowerCase().endsWith('.pdf') ||
            (doc.url || '').toLowerCase().endsWith('.pdf');
          const finalBlob =
            isPdfFile && blob.type !== 'application/pdf'
              ? new Blob([blob], { type: 'application/pdf' })
              : blob;

          if (active) {
            createdUrl = URL.createObjectURL(finalBlob);
            setBlobUrl(createdUrl);
            setIsLoading(false);
          }
        })
        .catch((err) => {
          console.warn('[DocumentViewerModal] Error cargando documento autenticado:', err);
          if (active) {
            setBlobUrl(null);
            setLoadError(err?.message || 'No se pudo cargar el documento oficial.');
            setIsLoading(false);
          }
        });
    }

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [isOpen, doc]);

  if (!isOpen || !doc) return null;

  const rawActiveUrl = blobUrl || '';
  const activeUrl = isSafeViewerUrl(rawActiveUrl) ? rawActiveUrl : '';

  const filename = (doc.nombre || '').toLowerCase();
  const urlLower = (doc.url || '').toLowerCase();
  const isPdf =
    filename.endsWith('.pdf') ||
    urlLower.endsWith('.pdf') ||
    urlLower.includes('.pdf?') ||
    doc.tipo?.toLowerCase().includes('pdf') ||
    doc.fileData?.toLowerCase().startsWith('data:application/pdf');
  const isImage =
    filename.endsWith('.jpg') ||
    filename.endsWith('.jpeg') ||
    filename.endsWith('.png') ||
    filename.endsWith('.webp') ||
    urlLower.endsWith('.jpg') ||
    urlLower.endsWith('.jpeg') ||
    urlLower.endsWith('.png') ||
    urlLower.endsWith('.webp') ||
    urlLower.includes('.jpg?') ||
    urlLower.includes('.jpeg?') ||
    urlLower.includes('.png?') ||
    /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(doc.fileData || '');

  const handleDownload = () => {
    if (activeUrl && isSafeViewerUrl(activeUrl)) {
      const a = window.document.createElement('a');
      a.href = activeUrl;
      a.download = doc.nombre;
      a.rel = 'noopener noreferrer';
      a.click();
    } else if (doc.url) {
      void apiClient.downloadDocumentSecurely(doc.url, doc.nombre).catch((err) => {
        console.error('[DocumentViewerModal] Error descargando documento:', err);
        setLoadError(err?.message || 'No se pudo descargar el documento.');
      });
    }
  };

  const handlePrint = () => {
    if (!activeUrl || !isSafeViewerUrl(activeUrl)) return;

    if (isImage) {
      const printWindow = window.open('', '_blank');
      if (printWindow) {
        printWindow.opener = null;
        const printDoc = printWindow.document;
        printDoc.title = doc.nombre || 'Documento';
        printDoc.body.innerHTML = '';
        printDoc.body.style.margin = '0';
        printDoc.body.style.display = 'flex';
        printDoc.body.style.justifyContent = 'center';
        printDoc.body.style.alignItems = 'center';
        printDoc.body.style.minHeight = '100vh';

        const img = printDoc.createElement('img');
        img.src = activeUrl;
        img.alt = doc.nombre || 'Documento';
        img.style.maxWidth = '100%';
        img.style.maxHeight = '100vh';
        img.addEventListener('load', () => {
          printWindow.focus();
          printWindow.print();
          printWindow.close();
        });
        printDoc.body.appendChild(img);
      }
    } else {
      window.open(activeUrl, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-2 sm:p-4 bg-slate-900/80 backdrop-blur-xs select-none animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Cabecera institucional del Visor */}
        <div className="bg-slate-900 text-white px-4 py-3 sm:px-6 flex items-center justify-between gap-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-600/30 text-emerald-400 border border-emerald-500/40 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold truncate max-w-md" title={doc.nombre}>
                  {doc.nombre}
                </h3>
                {doc.tipo && (
                  <span className="hidden sm:inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-emerald-300 border border-slate-700">
                    {doc.tipo.replace(/_/g, ' ')}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                {doc.fechaSubida ? `Fecha: ${formatDateDDMMYYYY(doc.fechaSubida)}` : 'Documento oficial de censo'}
                {doc.tamano ? ` · ${doc.tamano}` : ''}
              </p>
            </div>
          </div>

          {/* Barra de Herramientas y Acciones */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isImage && (
              <>
                <button
                  type="button"
                  onClick={() => setZoom((prev) => Math.max(50, prev - 25))}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
                  title="Alejar"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono text-slate-400 px-1">{zoom}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((prev) => Math.min(250, prev + 25))}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
                  title="Acercar"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setRotation((prev) => (prev + 90) % 360)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
                  title="Girar 90°"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
                <div className="w-px h-5 bg-slate-700 mx-1 hidden sm:block" />
              </>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="p-1.5 sm:px-3 sm:py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              title="Imprimir documento"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">Imprimir</span>
            </button>

            <button
              type="button"
              onClick={handleDownload}
              className="px-2.5 py-1.5 sm:px-3 sm:py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              title="Descargar archivo en este equipo"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Descargar</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-900/60 text-slate-400 hover:text-rose-300 transition cursor-pointer ml-1"
              title="Cerrar visor (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Contenido Visualizable */}
        <div className="flex-1 bg-slate-100/90 relative overflow-auto flex items-center justify-center p-2 sm:p-4">
          {isLoading ? (
            <div className="text-center p-8 bg-white rounded-2xl border border-gray-200 shadow-sm">
              <Loader2 className="w-10 h-10 text-emerald-600 animate-spin mx-auto mb-3" />
              <p className="text-xs font-bold text-gray-700">Cargando documento oficial...</p>
              <p className="text-[11px] text-gray-400 mt-1">Por favor espere un momento</p>
            </div>
          ) : loadError ? (
            <div className="text-center p-8 bg-white rounded-2xl border border-rose-200 shadow-sm max-w-md">
              <AlertCircle className="w-10 h-10 text-rose-500 mx-auto mb-2" />
              <h4 className="font-bold text-gray-800 text-sm mb-1">No se pudo visualizar el documento</h4>
              <p className="text-xs text-rose-600 mb-4">{loadError}</p>
              <button
                type="button"
                onClick={handleDownload}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Descargar archivo</span>
              </button>
            </div>
          ) : activeUrl ? (
            isPdf ? (
              <iframe
                src={`${activeUrl}#toolbar=1&navpanes=0`}
                title={doc.nombre}
                className="w-full h-full rounded-xl bg-white shadow-inner border border-gray-200"
              />
            ) : isImage ? (
              <div className="w-full h-full flex items-center justify-center overflow-auto p-4">
                <img
                  src={activeUrl}
                  alt={doc.nombre}
                  style={{
                    transform: `scale(${zoom / 100}) rotate(${rotation}deg)`,
                    transition: 'transform 0.2s ease-out',
                  }}
                  className="max-h-[75vh] max-w-full object-contain rounded-lg shadow-md border border-gray-200 bg-white"
                />
              </div>
            ) : (
              <div className="text-center p-8 bg-white rounded-2xl border border-gray-200 shadow-sm max-w-md">
                <FileText className="w-12 h-12 text-gray-400 mx-auto mb-3" />
                <h4 className="font-bold text-gray-900 text-sm mb-1">{doc.nombre}</h4>
                <p className="text-xs text-gray-500 mb-4 leading-relaxed">
                  Este formato de documento no dispone de vista previa interactiva en el navegador. Puede descargarlo o abrirlo externamente.
                </p>
                <div className="flex justify-center gap-2">
                  <button
                    onClick={handleDownload}
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Descargar archivo</span>
                  </button>
                  <a
                    href={activeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Abrir enlace</span>
                  </a>
                </div>
              </div>
            )
          ) : (
            <div className="text-center p-6 text-gray-500">
              <AlertCircle className="w-10 h-10 text-gray-400 mx-auto mb-2" />
              <p className="text-xs font-medium">No se ha podido cargar el origen del documento.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
