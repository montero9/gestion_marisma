import React, { useState, useMemo, useEffect } from 'react';
import {
  Animal,
  AnimalDocument,
  Owner,
  Stallion,
} from '../types/marisma';
import { ApiService } from '../services/apiService';
import { dialogService } from '../services/dialogService';
import { acquireBodyScrollLock } from '../utils/scrollLock';
import { formatDateDDMMYY } from '../utils/dateUtils';
import { OwnerSearchSelect } from './OwnerSearchSelect';
import {
  X,
  Upload,
  FileText,
  Link2,
  Search,
  Check,
  CheckSquare,
  Square,
  Users,
  Award,
  Loader2,
  AlertCircle,
} from 'lucide-react';

interface BatchDocumentModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeCampaign: string;
  animals: Animal[];
  stallions?: Stallion[];
  owners: Owner[];
  defaultEspecieFilter?: 'TODOS' | 'EQUINO' | 'BOVINO' | 'SEMENTAL';
  initialOwnerName?: string;
  existingDoc?: AnimalDocument | null;
  sourceEntityId?: string;
  onCompleted: (result: {
    document: AnimalDocument;
    attachedCount: number;
    skippedCount: number;
    updatedAnimals: Animal[];
    updatedStallions: Stallion[];
  }) => void;
}

interface SelectableTarget {
  kind: 'ANIMAL' | 'STALLION';
  id: string;
  plaza: string;
  nombre: string;
  identificacion: string;
  propietario: string;
  especieLabel: 'EQUINO' | 'BOVINO' | 'SEMENTAL';
  subLabel: string;
  alreadyHasUrl: boolean;
}

const normalizeUrl = (u?: string | null): string => (u || '').split('?')[0].trim();

export const BatchDocumentModal: React.FC<BatchDocumentModalProps> = ({
  isOpen,
  onClose,
  activeCampaign,
  animals,
  stallions = [],
  owners,
  defaultEspecieFilter = 'TODOS',
  initialOwnerName = '',
  existingDoc = null,
  sourceEntityId,
  onCompleted,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    return acquireBodyScrollLock();
  }, [isOpen]);

  const isLinkingExisting = Boolean(existingDoc);

  const [selectedOwner, setSelectedOwner] = useState(initialOwnerName);
  const [isOwnerDropdownOpen, setIsOwnerDropdownOpen] = useState(false);
  const [especieFilter, setEspecieFilter] = useState<'TODOS' | 'EQUINO' | 'BOVINO' | 'SEMENTAL'>(
    defaultEspecieFilter
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAnimalIds, setSelectedAnimalIds] = useState<Set<string>>(new Set());
  const [selectedStallionIds, setSelectedStallionIds] = useState<Set<string>>(new Set());

  const [docTipo, setDocTipo] = useState<AnimalDocument['tipo']>('GUIA_SANITARIA');
  const [docNombre, setDocNombre] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedOwner(initialOwnerName || '');
    setIsOwnerDropdownOpen(false);
    setEspecieFilter(defaultEspecieFilter);
    setSearchQuery('');
    setSelectedAnimalIds(new Set());
    setSelectedStallionIds(new Set());
    setDocTipo(existingDoc?.tipo || 'GUIA_SANITARIA');
    setDocNombre('');
    setSelectedFile(null);
    setFileError('');
    setIsSubmitting(false);
  }, [isOpen, initialOwnerName, defaultEspecieFilter, existingDoc]);

  const campaignOwners = useMemo(() => {
    const list = owners.filter((o) => !o.campana || o.campana === activeCampaign);
    const uniqueMap = new Map<string, Owner>();
    list.forEach((o) => {
      const key = (o.dniCif || o.nombreCompleto).trim().toUpperCase();
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, o);
      }
    });
    return Array.from(uniqueMap.values()).sort((a, b) =>
      a.nombreCompleto.localeCompare(b.nombreCompleto, 'es', { sensitivity: 'base' })
    );
  }, [owners, activeCampaign]);

  const existingUrl = normalizeUrl(existingDoc?.url);

  // Construir catálogo unificado de animales y sementales de la campaña activa
  const allTargets = useMemo<SelectableTarget[]>(() => {
    const list: SelectableTarget[] = [];

    animals
      .filter((a) => a.campana === activeCampaign && !a.esPlazaVacante)
      .forEach((a) => {
        const hasUrl = Boolean(
          existingUrl && (a.documentos || []).some((d) => normalizeUrl(d.url) === existingUrl)
        );
        list.push({
          kind: 'ANIMAL',
          id: a.id,
          plaza: a.plazaNumero || '-',
          nombre: a.tipo === 'BOVINO' ? a.identificacion1 || 'BOVINO' : a.nombreAnimal || 'SIN NOMBRE',
          identificacion: a.identificacion1 || a.identificacion2 || '-',
          propietario: a.propietario || '',
          especieLabel: a.tipo,
          subLabel: a.estadoPresencia === 'FUERA' ? 'Fuera (Temp.)' : 'En Marisma',
          alreadyHasUrl: hasUrl || a.id === sourceEntityId,
        });
      });

    stallions
      .filter((s) => s.campana === activeCampaign)
      .forEach((s) => {
        const hasUrl = Boolean(
          existingUrl && (s.documentos || []).some((d) => normalizeUrl(d.url) === existingUrl)
        );
        list.push({
          kind: 'STALLION',
          id: s.id,
          plaza: s.plazaNumero || 'SEMENTAL',
          nombre: s.nombre || s.identificacionChip || 'SEMENTAL',
          identificacion: s.identificacionChip || s.ueln || '-',
          propietario: s.propietario || '',
          especieLabel: 'SEMENTAL',
          subLabel: `Semental ${s.tipo === 'BOVINO' ? 'Bovino' : 'Equino'}`,
          alreadyHasUrl: hasUrl || s.id === sourceEntityId,
        });
      });

    return list.sort((a, b) =>
      a.plaza.localeCompare(b.plaza, 'es', { numeric: true, sensitivity: 'base' })
    );
  }, [animals, stallions, activeCampaign, existingUrl, sourceEntityId]);

  const filteredTargets = useMemo(() => {
    const ownerFilterUpper = selectedOwner.trim().toUpperCase();
    const q = searchQuery.trim().toLowerCase();

    return allTargets.filter((t) => {
      if (ownerFilterUpper && t.propietario.trim().toUpperCase() !== ownerFilterUpper) {
        return false;
      }
      if (especieFilter !== 'TODOS' && t.especieLabel !== especieFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.plaza.toLowerCase().includes(q) ||
        t.nombre.toLowerCase().includes(q) ||
        t.identificacion.toLowerCase().includes(q) ||
        t.propietario.toLowerCase().includes(q)
      );
    });
  }, [allTargets, selectedOwner, especieFilter, searchQuery]);

  if (!isOpen) return null;

  const totalSelectedCount = selectedAnimalIds.size + selectedStallionIds.size;

  const toggleTarget = (t: SelectableTarget) => {
    if (t.alreadyHasUrl) return;
    if (t.kind === 'ANIMAL') {
      setSelectedAnimalIds((prev) => {
        const next = new Set(prev);
        if (next.has(t.id)) next.delete(t.id);
        else next.add(t.id);
        return next;
      });
    } else {
      setSelectedStallionIds((prev) => {
        const next = new Set(prev);
        if (next.has(t.id)) next.delete(t.id);
        else next.add(t.id);
        return next;
      });
    }
  };

  const handleSelectAllVisible = () => {
    const nextAnimals = new Set(selectedAnimalIds);
    const nextStallions = new Set(selectedStallionIds);
    filteredTargets.forEach((t) => {
      if (t.alreadyHasUrl) return;
      if (t.kind === 'ANIMAL') nextAnimals.add(t.id);
      else nextStallions.add(t.id);
    });
    setSelectedAnimalIds(nextAnimals);
    setSelectedStallionIds(nextStallions);
  };

  const handleClearSelection = () => {
    setSelectedAnimalIds(new Set());
    setSelectedStallionIds(new Set());
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lower = file.name.toLowerCase();
    const validType =
      ['application/pdf', 'image/jpeg', 'image/png'].includes(file.type) ||
      lower.endsWith('.pdf') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.png');

    if (!validType) {
      setFileError('Sólo se permiten archivos PDF, JPG o PNG.');
      setSelectedFile(null);
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setFileError('El archivo excede el límite máximo de 25 MB permitido.');
      setSelectedFile(null);
      return;
    }

    setFileError('');
    setSelectedFile(file);
    if (!docNombre.trim()) {
      setDocNombre(file.name);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (totalSelectedCount === 0) {
      dialogService.showWarning(
        'Seleccione al menos un animal o semental al que asociar el documento.',
        'Destinos Requeridos'
      );
      return;
    }

    if (!isLinkingExisting && !selectedFile) {
      dialogService.showWarning(
        'Seleccione el archivo PDF, JPG o PNG que desea subir y compartir.',
        'Archivo Obligatorio'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const targetAnimalIds = Array.from(selectedAnimalIds);
      const targetStallionIds = Array.from(selectedStallionIds);

      const res = isLinkingExisting && existingDoc
        ? await ApiService.linkExistingDocumentToTargets({
            existingDoc,
            targetAnimalIds,
            targetStallionIds,
          })
        : await ApiService.uploadAndAttachSharedDocument({
            file: selectedFile!,
            tipo: docTipo,
            nombre: docNombre.trim() || selectedFile!.name,
            targetAnimalIds,
            targetStallionIds,
          });

      onCompleted(res);
      dialogService.showSuccess(
        `El documento "${res.document.nombre}" se ha asociado correctamente a ${res.attachedCount} ficha(s) usando un único archivo en el almacenamiento.`,
        'Documento Compartido Guardado'
      );
      onClose();
    } catch (err: any) {
      dialogService.showError(err?.message || 'No se pudo asociar el documento a las fichas seleccionadas.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overscroll-contain">
      <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-gray-200">
        {/* Header */}
        <div className="bg-[#0b5333] text-white px-5 sm:px-6 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            {isLinkingExisting ? (
              <Link2 className="w-5 h-5 text-emerald-200 shrink-0" />
            ) : (
              <Upload className="w-5 h-5 text-emerald-200 shrink-0" />
            )}
            <div>
              <h2 className="text-base sm:text-lg font-bold">
                {isLinkingExisting
                  ? 'Vincular Documento a Otros Animales'
                  : 'Subir Documento / Guía Compartida'}
              </h2>
              <p className="text-xs text-emerald-200">
                1 único archivo en Cloudflare R2 vinculado a varios animales · Campaña {activeCampaign}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1.5 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800/50 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 text-xs sm:text-sm">
          {/* Bloque Archivo: Subida nueva o Vista del archivo existente */}
          {isLinkingExisting && existingDoc ? (
            <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-xl flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0 border border-emerald-200">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-950 truncate">{existingDoc.nombre}</p>
                  <p className="text-[11px] text-emerald-800 mt-0.5">
                    {existingDoc.tipo.replace('_', ' ')} · {existingDoc.tamano} · Subido: {formatDateDDMMYY(existingDoc.fechaSubida)}
                  </p>
                  <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                    Se reutilizará el mismo archivo sin duplicar peso en el almacenamiento.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-xl space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-bold text-blue-950 flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-blue-700" />
                  1. Archivo Único y Tipo de Documento
                </span>
                <span className="text-[11px] font-semibold text-blue-800 bg-white px-2.5 py-0.5 rounded-full border border-blue-200">
                  Se sube 1 sola vez (máx. 25 MB)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Tipo de Documento *
                  </label>
                  <select
                    value={docTipo}
                    onChange={(e) => setDocTipo(e.target.value as AnimalDocument['tipo'])}
                    className="w-full text-xs px-3 py-2 bg-white border border-blue-300 rounded-lg font-medium"
                  >
                    <option value="GUIA_SANITARIA">Guía Sanitaria de Traslado</option>
                    <option value="PASAPORTE_DIE">Pasaporte Equino (DIE)</option>
                    <option value="TARJETA_MOVIMIENTO">Tarjeta Movimiento / DIB</option>
                    <option value="CERTIFICADO_SANEAMIENTO">Certificado Saneamiento</option>
                    <option value="FOTO_HIERRO">Fotografía del Hierro / Marca</option>
                    <option value="OTRO">Otro documento</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Nombre Descriptivo (Opcional)
                  </label>
                  <input
                    type="text"
                    value={docNombre}
                    onChange={(e) => setDocNombre(e.target.value)}
                    placeholder="Ej. Guía Sanitaria Nº 2026-..."
                    className="w-full text-xs px-3 py-2 bg-white border border-blue-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{selectedFile ? 'Cambiar Archivo' : 'Seleccionar Archivo (PDF, JPG, PNG)'}</span>
                  <input
                    type="file"
                    onChange={handleFileChange}
                    className="hidden"
                    accept=".pdf,.jpg,.jpeg,.png"
                  />
                </label>

                {selectedFile && (
                  <span className="text-xs font-semibold text-blue-950 bg-white px-2.5 py-1.5 rounded-lg border border-blue-200 truncate max-w-xs">
                    📎 {selectedFile.name} ({Math.max(1, Math.round(selectedFile.size / 1024))} KB)
                  </span>
                )}
              </div>

              {fileError && (
                <p className="text-xs text-rose-600 font-semibold flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{fileError}</span>
                </p>
              )}
            </div>
          )}

          {/* Bloque Filtros: Ganadero, Especie y Buscador */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-emerald-700" />
                {isLinkingExisting
                  ? 'Seleccionar Animales / Sementales de Destino'
                  : '2. Seleccionar Animales / Sementales que Aparecen en el Documento'}
              </span>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300">
                {totalSelectedCount} seleccionado{totalSelectedCount === 1 ? '' : 's'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-gray-600">
                    Filtrar por Ganadero (opcional)
                  </label>
                  {selectedOwner && (
                    <button
                      type="button"
                      onClick={() => setSelectedOwner('')}
                      className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 underline cursor-pointer"
                    >
                      Ver todos los ganaderos
                    </button>
                  )}
                </div>
                <OwnerSearchSelect
                  owners={campaignOwners}
                  value={selectedOwner}
                  campana={activeCampaign}
                  isOpen={isOwnerDropdownOpen}
                  onOpenChange={setIsOwnerDropdownOpen}
                  onSelect={(val) => {
                    setSelectedOwner(val);
                    setIsOwnerDropdownOpen(false);
                  }}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-600 mb-1">
                  Buscar por Plaza, Nombre o Chip/Crotal
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="HI001, microchip, nombre..."
                    className="w-full text-xs pl-9 pr-3 py-2.5 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                {(
                  [
                    { key: 'TODOS', label: 'Todos' },
                    { key: 'EQUINO', label: '🐎 Equinos' },
                    { key: 'BOVINO', label: '🐂 Bovinos' },
                    { key: 'SEMENTAL', label: '🏆 Sementales' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setEspecieFilter(tab.key)}
                    className={`px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                      especieFilter === tab.key
                        ? 'bg-emerald-700 text-white border-emerald-800'
                        : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={handleSelectAllVisible}
                  className="px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-lg font-bold transition cursor-pointer"
                >
                  Marcar visibles
                </button>
                {totalSelectedCount > 0 && (
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="px-2.5 py-1 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-lg font-bold transition cursor-pointer"
                  >
                    Limpiar ({totalSelectedCount})
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Lista de checkboxes */}
          <div className="border border-gray-200 rounded-xl overflow-hidden divide-y divide-gray-100 max-h-64 overflow-y-auto bg-white">
            {filteredTargets.length === 0 ? (
              <div className="py-8 text-center text-xs text-gray-500">
                No hay animales o sementales que coincidan con el filtro actual en la campaña {activeCampaign}.
              </div>
            ) : (
              filteredTargets.map((t) => {
                const isChecked =
                  t.kind === 'ANIMAL'
                    ? selectedAnimalIds.has(t.id)
                    : selectedStallionIds.has(t.id);

                return (
                  <button
                    key={`${t.kind}-${t.id}`}
                    type="button"
                    disabled={t.alreadyHasUrl}
                    onClick={() => toggleTarget(t)}
                    className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition ${
                      t.alreadyHasUrl
                        ? 'bg-gray-50 opacity-60 cursor-not-allowed'
                        : isChecked
                        ? 'bg-emerald-50/70 hover:bg-emerald-100/60 cursor-pointer'
                        : 'hover:bg-slate-50 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="shrink-0 text-emerald-700">
                        {t.alreadyHasUrl ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : isChecked ? (
                          <CheckSquare className="w-4 h-4 text-emerald-700" />
                        ) : (
                          <Square className="w-4 h-4 text-gray-400" />
                        )}
                      </span>
                      <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-gray-900 shrink-0">
                        {t.plaza}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-xs text-gray-900 truncate">
                            {t.nombre}
                          </span>
                          {t.especieLabel === 'SEMENTAL' && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-300">
                              <Award className="w-2.5 h-2.5" />
                              {t.subLabel}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-gray-500 truncate">
                          <span className="font-mono">{t.identificacion}</span> · {t.propietario}
                        </div>
                      </div>
                    </div>

                    {t.alreadyHasUrl && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 shrink-0">
                        Ya vinculado
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="pt-3 border-t border-gray-200 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition cursor-pointer"
            >
              Cancelar
            </button>

            <button
              type="submit"
              disabled={isSubmitting || totalSelectedCount === 0 || (!isLinkingExisting && !selectedFile)}
              className="flex items-center gap-2 px-5 py-2.5 bg-[#008744] hover:bg-[#00743a] disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold rounded-lg shadow-sm transition cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isLinkingExisting ? 'Vinculando...' : 'Subiendo y Vinculando...'}</span>
                </>
              ) : (
                <>
                  {isLinkingExisting ? <Link2 className="w-4 h-4" /> : <Upload className="w-4 h-4" />}
                  <span>
                    {isLinkingExisting
                      ? `Vincular a ${totalSelectedCount} ficha${totalSelectedCount === 1 ? '' : 's'}`
                      : `Subir y Asociar a ${totalSelectedCount} ficha${totalSelectedCount === 1 ? '' : 's'}`}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
