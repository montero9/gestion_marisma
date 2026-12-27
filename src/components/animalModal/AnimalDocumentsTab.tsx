import React from 'react';
import { AnimalDocument, User } from '../../types/marisma';
import { formatDateDDMMYYYY } from '../../utils/dateUtils';
import { DocumentToView } from '../DocumentViewerModal';
import { FileText, Upload, Lock, Eye, Download, Link2, Trash2 } from 'lucide-react';

interface AnimalDocumentsTabProps {
  documentos: AnimalDocument[];
  newDocTipo: AnimalDocument['tipo'];
  setNewDocTipo: React.Dispatch<React.SetStateAction<AnimalDocument['tipo']>>;
  isUploadingDoc: boolean;
  uploadError: string;
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  isDocumentFromEntrada: (doc: AnimalDocument) => boolean;
  setViewingDoc: React.Dispatch<React.SetStateAction<DocumentToView | null>>;
  onDownloadDocument: (doc: AnimalDocument) => void;
  onDeleteDocument: (docId: string) => void;
  currentUser: User;
  propietario: string;
  draftAnimalId: string;
  unsavedDocUrlsRef: React.RefObject<Set<string>>;
  onLinkDocumentToOthers?: (doc: AnimalDocument, ownerName: string, animalId: string) => void;
}

export const AnimalDocumentsTab: React.FC<AnimalDocumentsTabProps> = ({
  documentos,
  newDocTipo,
  setNewDocTipo,
  isUploadingDoc,
  uploadError,
  onFileUpload,
  isDocumentFromEntrada,
  setViewingDoc,
  onDownloadDocument,
  onDeleteDocument,
  currentUser,
  propietario,
  draftAnimalId,
  unsavedDocUrlsRef,
  onLinkDocumentToOthers,
}) => {
  return (
    <div className="space-y-4">
      <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-xl">
        <h3 className="text-sm font-bold text-blue-950 flex items-center gap-1.5 mb-1">
          <FileText className="w-4 h-4 text-blue-700" />
          <span>Subir Documentos del Animal</span>
        </h3>
        <p className="text-xs text-blue-800">
          Pasaporte equino DIE, guía sanitaria de traslado, tarjeta de movimiento ganadero, certificado de saneamiento o fotografía del hierro.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <select
            value={newDocTipo}
            onChange={(e) => setNewDocTipo(e.target.value as any)}
            className="text-xs px-3 py-2 bg-white border border-blue-300 rounded-lg font-medium"
          >
            <option value="PASAPORTE_DIE">Pasaporte Equino (DIE)</option>
            <option value="TARJETA_MOVIMIENTO">Tarjeta Movimiento / DIB</option>
            <option value="GUIA_SANITARIA">Guía Sanitaria de Traslado</option>
            <option value="CERTIFICADO_SANEAMIENTO">Certificado Saneamiento</option>
            <option value="FOTO_HIERRO">Fotografía del Hierro / Marca</option>
            <option value="OTRO">Otro documento</option>
          </select>

          <label
            className={`flex items-center gap-1.5 px-3 py-2 text-white rounded-lg text-xs font-bold transition shadow-xs ${
              isUploadingDoc
                ? 'bg-blue-400 cursor-not-allowed'
                : 'bg-blue-600 hover:bg-blue-700 cursor-pointer'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>
              {isUploadingDoc ? 'Subiendo archivo...' : 'Seleccionar Archivo (PDF, JPG, PNG)'}
            </span>
            <input
              type="file"
              onChange={onFileUpload}
              disabled={isUploadingDoc}
              className="hidden"
              accept=".pdf,.jpg,.jpeg,.png"
            />
          </label>
        </div>

        {uploadError && (
          <p className="text-xs text-rose-600 mt-2 font-medium">{uploadError}</p>
        )}
      </div>

      {/* Document List */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider">
          Documentos Registrados ({documentos.length})
        </h4>

        {documentos.length === 0 ? (
          <div className="text-center py-8 bg-gray-50 rounded-xl border border-gray-200 text-gray-500">
            <p className="text-xs font-medium">No hay documentos adjuntos para este animal</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2">
            {documentos.map((doc) => {
              const fromEntrada = isDocumentFromEntrada(doc);
              return (
                <div
                  key={doc.id}
                  className="flex items-center justify-between p-3 bg-white border border-gray-200 rounded-xl hover:border-emerald-400 transition shadow-xs group"
                >
                  <div
                    onClick={() => setViewingDoc(doc)}
                    className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer"
                    title="Haga clic para examinar el documento"
                  >
                    <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold text-xs shrink-0 border border-emerald-100 group-hover:bg-emerald-100 transition">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs font-bold text-gray-900 group-hover:text-emerald-800 transition truncate">{doc.nombre}</p>
                        {fromEntrada && (
                          <span
                            className="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded border border-amber-200 shrink-0"
                            title="Subido desde Permisos de Entrada: solo puede eliminarse desde esa solicitud"
                          >
                            <Lock className="w-2.5 h-2.5" />
                            <span>Subido desde Entradas</span>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-gray-500 mt-0.5">
                        <span className="font-semibold text-emerald-800 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                          {doc.tipo.replace('_', ' ')}
                        </span>
                        <span>· Subido: {formatDateDDMMYYYY(doc.fechaSubida)}</span>
                        <span>· {doc.tamano}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 ml-2">
                    <button
                      type="button"
                      onClick={() => setViewingDoc(doc)}
                      className="p-1.5 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                      title="Examinar documento en pantalla"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadDocument(doc)}
                      className="p-1.5 text-gray-400 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                      title="Descargar documento al ordenador"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    {currentUser?.rol === 'ADMINISTRADOR' && doc.url && onLinkDocumentToOthers && (
                      <button
                        type="button"
                        onClick={() => {
                          if (doc.url) unsavedDocUrlsRef.current.delete(doc.url);
                          onLinkDocumentToOthers(doc, propietario, draftAnimalId);
                        }}
                        className="p-1.5 text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 rounded-lg transition cursor-pointer"
                        title="Vincular este mismo archivo a otros animales sin duplicar espacio"
                      >
                        <Link2 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteDocument(doc.id)}
                      className={
                        fromEntrada
                          ? 'p-1.5 text-amber-600 hover:text-amber-800 hover:bg-amber-50 rounded-lg transition cursor-not-allowed'
                          : 'p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer'
                      }
                      title={
                        fromEntrada
                          ? 'No se puede borrar desde la ficha: documento subido desde Entradas (pulse para ver detalle)'
                          : 'Eliminar documento'
                      }
                    >
                      {fromEntrada ? <Lock className="w-4 h-4" /> : <Trash2 className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
