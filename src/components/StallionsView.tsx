import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Stallion,
  Owner,
  AnimalType,
  Animal,
  AnimalDocument,
  Annotation,
  Movement,
  User,
} from '../types/marisma';
import { CAPAS_PELAJES, toInputDate, fromInputDate, getNextStallionCode } from '../constants/capas';
import {
  Award,
  Plus,
  Search,
  Edit2,
  Trash2,
  X,
  Save,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  Check,
  Eye,
  ArrowLeftRight,
  FileText,
  MessageSquare,
  History,
  Upload,
  Download,
  Pencil,
  ArrowDownLeft,
  ArrowUpRight,
  Lock,
  Link2,
} from 'lucide-react';
import { formatDateDDMMYY } from '../utils/dateUtils';
import { dialogService } from '../services/dialogService';
import { acquireBodyScrollLock } from '../utils/scrollLock';
import { OwnerSearchSelect } from './OwnerSearchSelect';
import { DocumentViewerModal, DocumentToView } from './DocumentViewerModal';
import { ApiService } from '../services/apiService';
import { apiClient } from '../services/apiClient';

interface StallionsViewProps {
  stallions: Stallion[];
  allStallions?: Stallion[];
  animals?: Animal[];
  movements?: Movement[];
  owners: Owner[];
  activeCampaign: string;
  currentUser?: User;
  initialType?: 'TODOS' | AnimalType;
  backLabel?: string;
  onSaveStallion: (stallion: Stallion) => void;
  onDeleteStallion: (id: string) => void;
  onRegisterMovement?: (stallion: Stallion) => void;
  onUpdateMovement?: (movement: Movement) => Promise<void> | void;
  onDeleteMovement?: (movementId: string) => Promise<void> | void;
  onLinkDocumentToOthers?: (doc: AnimalDocument, ownerName: string, stallionId: string) => void;
  focusedStallionId?: string | null;
  onClearFocusedStallion?: () => void;
  onBack?: () => void;
}

export const StallionsView: React.FC<StallionsViewProps> = ({
  stallions,
  allStallions = [],
  animals = [],
  movements = [],
  owners,
  activeCampaign,
  currentUser,
  initialType = 'TODOS',
  backLabel,
  onSaveStallion,
  onDeleteStallion,
  onRegisterMovement,
  onUpdateMovement,
  onDeleteMovement,
  onLinkDocumentToOthers,
  focusedStallionId,
  onClearFocusedStallion,
  onBack,
}) => {
  const isReadOnly = currentUser?.rol !== 'ADMINISTRADOR';
  const [selectedType, setSelectedType] = useState<'TODOS' | AnimalType>(initialType);
  const [search, setSearch] = useState('');
  const [sortField, setSortField] = useState<'plazaNumero' | 'propietario'>('plazaNumero');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const handleSort = (field: 'plazaNumero' | 'propietario') => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };
  const [selectedStallion, setSelectedStallion] = useState<Stallion | null>(null);
  const [modalInitialTab, setModalInitialTab] = useState<'DATOS' | 'DOCUMENTOS' | 'ANOTACIONES' | 'MOVIMIENTOS'>('DATOS');
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    if (!focusedStallionId) return;
    const found =
      stallions.find((s) => s.id === focusedStallionId) ||
      allStallions.find((s) => s.id === focusedStallionId);
    if (found) {
      setSelectedType(found.tipo);
      setSelectedStallion(found);
      setModalInitialTab('DATOS');
      setIsModalOpen(true);
    }
    onClearFocusedStallion?.();
  }, [focusedStallionId, stallions, allStallions, onClearFocusedStallion]);

  const liveSelectedStallion = useMemo(() => {
    if (!selectedStallion) return null;
    return stallions.find((s) => s.id === selectedStallion.id) || selectedStallion;
  }, [stallions, selectedStallion]);

  // Counts by species
  const counts = useMemo(() => {
    return {
      todos: stallions.length,
      equinos: stallions.filter((s) => s.tipo === 'EQUINO').length,
      bovinos: stallions.filter((s) => s.tipo === 'BOVINO').length,
    };
  }, [stallions]);

  const speciesStallions = useMemo(() => {
    if (selectedType === 'TODOS') return stallions;
    return stallions.filter((s) => s.tipo === selectedType);
  }, [stallions, selectedType]);

  const authCounts = useMemo(() => {
    return {
      autorizados: speciesStallions.filter((s) => s.estadoAprobacion === 'AUTORIZADO').length,
      pendientes: speciesStallions.filter((s) => s.estadoAprobacion === 'PENDIENTE_VALORACION').length,
      noAutorizados: speciesStallions.filter((s) => s.estadoAprobacion === 'NO_AUTORIZADO').length,
    };
  }, [speciesStallions]);

  // Filtered by species tab first, then search query, ordered alphabetically by owner name
  const filteredStallions = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = speciesStallions.filter((s) => {
      if (!q) return true;
      return (
        (s.plazaNumero || '').toLowerCase().includes(q) ||
        (s.nombre || '').toLowerCase().includes(q) ||
        (s.propietario || '').toLowerCase().includes(q) ||
        (s.identificacionChip || '').toLowerCase().includes(q) ||
        (s.ueln || '').toLowerCase().includes(q) ||
        (s.capa || '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortField === 'plazaNumero') {
        const codeA = (a.plazaNumero || '').trim().toUpperCase();
        const codeB = (b.plazaNumero || '').trim().toUpperCase();
        if (!codeA && !codeB) {
          return (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' });
        }
        if (!codeA) return 1;
        if (!codeB) return -1;
        const cmpCode = codeA.localeCompare(codeB, 'es', { numeric: true, sensitivity: 'base' });
        if (cmpCode !== 0) {
          return sortDirection === 'asc' ? cmpCode : -cmpCode;
        }
        return (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' });
      }

      const propA = (a.propietario || '').trim();
      const propB = (b.propietario || '').trim();
      const cmp = propA.localeCompare(propB, 'es', { sensitivity: 'base' });
      if (cmp !== 0) {
        return sortDirection === 'asc' ? cmp : -cmp;
      }
      return (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' });
    });
  }, [speciesStallions, search, sortField, sortDirection]);

  const defaultModalType: AnimalType =
    selectedType === 'BOVINO' ? 'BOVINO' : 'EQUINO';

  return (
    <div className="space-y-5">
      {/* Header card */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5 sm:p-6">
        {onBack && (
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-emerald-800 hover:text-emerald-950 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3.5 py-1.5 rounded-lg transition mb-3 cursor-pointer shadow-xs"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{backLabel || '← Volver al Listado de Ganado'}</span>
          </button>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight">
                SEMENTALES AUTORIZADOS · HINOJOS
              </h1>
              <span className="bg-amber-100 text-amber-900 text-xs font-bold px-2.5 py-0.5 rounded-full border border-amber-300">
                Campaña {activeCampaign}
              </span>
            </div>
          </div>

          {!isReadOnly && (
            <button
              onClick={() => {
                setSelectedStallion(null);
                setModalInitialTab('DATOS');
                setIsModalOpen(true);
              }}
              className="flex items-center gap-2 px-5 py-2.5 bg-[#008744] hover:bg-[#00743a] text-white text-sm font-bold rounded-lg shadow-sm transition"
            >
              <Plus className="w-5 h-5 stroke-[2.5]" />
              <span>NUEVO SEMENTAL</span>
            </button>
          )}
        </div>

        {/* Species Selector Tabs */}
        <div className="mt-5 pt-4 border-t border-gray-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {/* Todos tab */}
            <button
              type="button"
              onClick={() => setSelectedType('TODOS')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 ${
                selectedType === 'TODOS'
                  ? 'bg-gray-900 text-white shadow-xs'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              <span>Todos los Sementales</span>
              <span
                className={`text-[11px] px-1.5 py-0.2 rounded-full font-bold ${
                  selectedType === 'TODOS'
                    ? 'bg-gray-700 text-white'
                    : 'bg-gray-200 text-gray-800'
                }`}
              >
                {counts.todos}
              </span>
            </button>

            {/* Equinos tab */}
            <button
              type="button"
              onClick={() => setSelectedType('EQUINO')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 ${
                selectedType === 'EQUINO'
                  ? 'bg-amber-800 text-white shadow-xs'
                  : 'bg-amber-50 text-amber-900 hover:bg-amber-100 border border-amber-200'
              }`}
            >
              <span className="text-base leading-none">🐎</span>
              <span>Sementales Equinos (Caballos)</span>
              <span
                className={`text-[11px] px-1.5 py-0.2 rounded-full font-bold ${
                  selectedType === 'EQUINO'
                    ? 'bg-amber-950 text-white'
                    : 'bg-amber-200 text-amber-900'
                }`}
              >
                {counts.equinos}
              </span>
            </button>

            {/* Bovinos tab */}
            <button
              type="button"
              onClick={() => setSelectedType('BOVINO')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 ${
                selectedType === 'BOVINO'
                  ? 'bg-emerald-800 text-white shadow-xs'
                  : 'bg-emerald-50 text-emerald-900 hover:bg-emerald-100 border border-emerald-200'
              }`}
            >
              <span className="text-base leading-none">🐂</span>
              <span>Sementales Bovinos (Toros)</span>
              <span
                className={`text-[11px] px-1.5 py-0.2 rounded-full font-bold ${
                  selectedType === 'BOVINO'
                    ? 'bg-emerald-950 text-white'
                    : 'bg-emerald-200 text-emerald-900'
                }`}
              >
                {counts.bovinos}
              </span>
            </button>
          </div>

          {/* Quick Search */}
          <div className="relative w-full md:w-72">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
              <Search className="w-4 h-4" aria-hidden="true" />
            </div>
            <input
              type="text"
              aria-label="Buscar semental por nombre, ganadero, chip o crotal"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                selectedType === 'BOVINO'
                  ? 'Buscar por Toro, Ganadero, Crotal…'
                  : selectedType === 'EQUINO'
                  ? 'Buscar por Caballo, Ganadero, Chip…'
                  : 'Buscar semental, ganadero, chip, crotal…'
              }
              className="w-full pl-9 pr-8 py-2 border border-gray-300 rounded-lg text-xs sm:text-sm bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 transition-colors"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpiar búsqueda de sementales"
                className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-gray-400 hover:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Table Card (Misma estructura de tabla agrupada por propietario que AnimalTable) */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-[#111827] text-white border-b border-gray-800 text-[11px] font-bold tracking-wider uppercase leading-tight">
                <th
                  aria-sort={
                    sortField === 'plazaNumero'
                      ? sortDirection === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                  className="py-1 px-1 text-center whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => handleSort('plazaNumero')}
                    className={`w-full py-1.5 px-2 rounded cursor-pointer transition-colors select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                      sortField === 'plazaNumero'
                        ? 'bg-gray-800 text-emerald-400 font-black'
                        : 'hover:bg-gray-800/60 text-white'
                    }`}
                    title="Ordenar por Código de Semental (SEM / SEMB)"
                  >
                    <div className="flex items-center justify-center gap-1">
                      <div>
                        <div>CÓDIGO</div>
                        <div className="text-[10px] text-amber-300 font-normal">IDENT.</div>
                      </div>
                      {sortField === 'plazaNumero' &&
                        (sortDirection === 'asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <ArrowDown className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        ))}
                    </div>
                  </button>
                </th>
                <th
                  aria-sort={
                    sortField === 'propietario'
                      ? sortDirection === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                  className="py-1 px-1 w-[200px] max-w-[200px] leading-tight"
                >
                  <button
                    type="button"
                    onClick={() => handleSort('propietario')}
                    className={`w-full text-left py-1.5 px-2 rounded cursor-pointer transition-colors select-none group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                      sortField === 'propietario'
                        ? 'bg-gray-800 text-emerald-400 font-black'
                        : 'hover:bg-gray-800/60 text-white'
                    }`}
                    title="Ordenar alfabéticamente por Propietario / Ganadero"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>PROPIETARIO / GANADERO</span>
                      {sortField === 'propietario' &&
                        (sortDirection === 'asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <ArrowDown className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        ))}
                    </div>
                  </button>
                </th>
                <th className="py-2.5 px-2 whitespace-nowrap">
                  <div>IDENTIFICACIÓN</div>
                  <div className="text-[10px] text-gray-300 font-normal">
                    {selectedType === 'BOVINO'
                      ? 'CROTAL / DIIA'
                      : selectedType === 'EQUINO'
                      ? 'CHIP / UELN'
                      : 'CHIP / CROTAL'}
                  </div>
                </th>
                <th className="py-2.5 px-2 whitespace-nowrap">NOMBRE SEMENTAL</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">
                  <div>F.N.</div>
                  <div className="text-[10px] text-gray-300 font-normal">NACIMIENTO</div>
                </th>
                <th className="py-2.5 px-2 whitespace-nowrap">CAPA</th>
                <th className="py-2.5 px-2 whitespace-nowrap text-center">
                  <div>FECHA UL RV</div>
                  <div className="text-[10px] text-gray-300 font-normal">ESTADO</div>
                </th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">DOCS / NOTAS</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">GESTIÓN</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              {filteredStallions.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="py-12 text-center text-gray-500"
                  >
                    <p className="text-2xl mb-2">{selectedType === 'BOVINO' ? '🐂' : '🐎'}</p>
                    <p className="text-base font-bold text-gray-800">
                      {selectedType === 'BOVINO'
                        ? 'No hay toros sementales bovinos que coincidan'
                        : selectedType === 'EQUINO'
                        ? 'No hay caballos sementales equinos que coincidan'
                        : 'No hay sementales que coincidan'}
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      {search
                        ? 'Prueba a cambiar o limpiar el texto de búsqueda.'
                        : 'Puedes registrar un nuevo semental reproductor con el botón superior.'}
                    </p>
                    {search ? (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        className="mt-3 px-3 py-1.5 bg-emerald-600 text-white rounded text-xs font-medium cursor-pointer"
                      >
                        Limpiar búsqueda
                      </button>
                    ) : (
                      !isReadOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStallion(null);
                            setIsModalOpen(true);
                          }}
                          className="mt-4 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>
                            Registrar {selectedType === 'BOVINO' ? 'Toro Bovino' : 'Semental'}
                          </span>
                        </button>
                      )
                    )}
                  </td>
                </tr>
              ) : (
                filteredStallions.map((st, idx) => {
                  const prevStallion = idx > 0 ? filteredStallions[idx - 1] : null;
                  const isNewOwner =
                    !prevStallion ||
                    (prevStallion.propietario || '').trim().toLowerCase() !==
                      (st.propietario || '').trim().toLowerCase();
                  const ownerBorderClass =
                    idx > 0 && isNewOwner ? 'border-t-2 border-t-slate-400' : '';

                  const leftBorderClass =
                    st.estadoAprobacion === 'AUTORIZADO'
                      ? 'border-l-4 border-l-emerald-600'
                      : st.estadoAprobacion === 'NO_AUTORIZADO'
                      ? 'border-l-4 border-l-rose-500'
                      : 'border-l-4 border-l-amber-500';
                  const bgHoverClass =
                    st.estadoAprobacion === 'AUTORIZADO'
                      ? 'hover:bg-slate-50/80'
                      : st.estadoAprobacion === 'NO_AUTORIZADO'
                      ? 'hover:bg-rose-50/30'
                      : 'hover:bg-amber-50/30';

                  return (
                    <tr
                      key={st.id}
                      className={`${leftBorderClass} ${bgHoverClass} ${ownerBorderClass} transition-colors group`}
                    >
                      {/* Código Interno Semental (SEM01 / SEMB01) */}
                      <td className="py-2.5 px-2 text-center whitespace-nowrap font-mono">
                        <span
                          className={`inline-block font-bold text-xs px-2 py-0.5 rounded border ${
                            st.plazaNumero
                              ? st.tipo === 'BOVINO'
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                : 'bg-amber-50 text-amber-900 border-amber-300'
                              : 'bg-gray-100 text-gray-500 border-gray-200'
                          }`}
                          title="Identificador interno de semental (no computa plaza en el censo)"
                        >
                          {st.plazaNumero || '-'}
                        </span>
                      </td>

                      {/* Propietario / Ganadero en 2 líneas como en AnimalTable */}
                      <td className="py-2 px-2 w-[200px] max-w-[200px]">
                        <div
                          className="font-medium text-gray-900 text-xs leading-tight line-clamp-2 break-words"
                          title={st.propietario}
                        >
                          {st.propietario || '-'}
                        </div>
                      </td>

                      {/* Identificación (Chip/Crotal y UELN en segunda línea) */}
                      <td className="py-2.5 px-2 whitespace-nowrap font-mono text-xs">
                        <div className="font-semibold text-gray-900">
                          {st.identificacionChip || '-'}
                        </div>
                        {st.ueln && st.ueln !== st.identificacionChip && (
                          <div className="text-[11px] text-gray-500 font-normal">
                            {st.ueln}
                          </div>
                        )}
                      </td>

                      {/* Nombre Semental */}
                      <td className="py-2.5 px-2 font-bold text-emerald-950 text-xs leading-snug break-words">
                        <div>
                          {st.nombre || (
                            <span className="text-gray-400 font-normal italic">Sin nombre</span>
                          )}
                        </div>
                        {st.observaciones && (
                          <div
                            className="text-[11px] font-normal text-gray-500 line-clamp-1 mt-0.5"
                            title={st.observaciones}
                          >
                            {st.observaciones}
                          </div>
                        )}
                      </td>

                      {/* Fecha Nacimiento */}
                      <td className="py-2.5 px-2 text-center whitespace-nowrap font-mono text-xs font-semibold text-gray-800">
                        {formatDateDDMMYY(st.fechaNacimiento)}
                      </td>

                      {/* Capa */}
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-900 border border-amber-200">
                          {st.capa || '-'}
                        </span>
                      </td>

                      {/* Fecha Ultima Revision / Estado en marisma: igual que en AnimalTable */}
                      <td className="py-2.5 px-2 whitespace-nowrap text-center">
                        <div className="inline-flex flex-col items-center gap-1">
                          {st.estadoPresencia === 'FUERA' ? (
                            <span
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-300"
                              title={
                                st.fechaSalidaMarisma
                                  ? `Salida registrada: ${formatDateDDMMYY(st.fechaSalidaMarisma)}`
                                  : 'Actualmente fuera de la marisma'
                              }
                            >
                              🟡 Fuera (Temporal)
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200"
                              title={
                                st.fechaEntradaMarisma
                                  ? `Entrada registrada: ${formatDateDDMMYY(st.fechaEntradaMarisma)}`
                                  : 'Actualmente en la marisma'
                              }
                            >
                              🟢 En Marisma
                            </span>
                          )}
                          <span className="font-mono text-xs font-semibold text-gray-700">
                            {formatDateDDMMYY(
                              st.estadoPresencia === 'FUERA'
                                ? st.fechaSalidaMarisma
                                : st.fechaEntradaMarisma
                            )}
                          </span>
                        </div>
                      </td>

                      {/* Docs / Notas */}
                      <td className="py-2.5 px-2 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStallion(st);
                              setModalInitialTab('DOCUMENTOS');
                              setIsModalOpen(true);
                            }}
                            title={`Ver Documentos (${(st.documentos || []).length})`}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                              (st.documentos || []).length > 0
                                ? 'bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100'
                                : 'bg-gray-50 text-gray-400 border border-gray-200 hover:bg-gray-100'
                            }`}
                          >
                            <FileText className="w-3 h-3" />
                            <span>{(st.documentos || []).length}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStallion(st);
                              setModalInitialTab('ANOTACIONES');
                              setIsModalOpen(true);
                            }}
                            title={`Ver Anotaciones (${(st.anotaciones || []).length})`}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                              (st.anotaciones || []).length > 0
                                ? 'bg-amber-50 text-amber-800 border border-amber-300 hover:bg-amber-100'
                                : 'bg-gray-50 text-gray-400 border border-gray-200 hover:bg-gray-100'
                            }`}
                          >
                            <MessageSquare className="w-3 h-3" />
                            <span>{(st.anotaciones || []).length}</span>
                          </button>
                        </div>
                      </td>

                      {/* Gestión */}
                      <td className="py-2.5 px-2 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStallion(st);
                              setModalInitialTab('DATOS');
                              setIsModalOpen(true);
                            }}
                            aria-label={`Ver ficha completa de ${st.nombre}`}
                            className="p-1.5 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                            title="Ver ficha completa (Datos, Documentos, Anotaciones, Movimientos)"
                          >
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          </button>
                          {!isReadOnly && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedStallion(st);
                                  setModalInitialTab('DATOS');
                                  setIsModalOpen(true);
                                }}
                                aria-label={`Editar semental ${st.nombre}`}
                                className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                title="Editar semental"
                              >
                                <Edit2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                              {onRegisterMovement && (
                                <button
                                  type="button"
                                  onClick={() => onRegisterMovement(st)}
                                  aria-label={`Registrar entrada o salida de ${st.nombre}`}
                                  className="p-1.5 text-amber-600 hover:text-amber-800 hover:bg-amber-50 rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                                  title="Registrar Entrada / Salida de la marisma"
                                >
                                  <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={async () => {
                                  const confirmed = await dialogService.confirm({
                                    title: 'Eliminar Semental',
                                    message: `¿Eliminar al semental "${st.nombre}"?`,
                                    isDestructive: true,
                                    confirmText: 'Eliminar',
                                  });
                                  if (confirmed) {
                                    onDeleteStallion(st.id);
                                  }
                                }}
                                aria-label={`Eliminar semental ${st.nombre}`}
                                className="p-1.5 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                                title="Eliminar semental"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Table footer info (Igual que en AnimalTable) */}
        <div className="bg-gray-50 px-4 py-3 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between text-xs text-gray-500 gap-2">
          <div>
            Mostrando <strong>{filteredStallions.length}</strong> de <strong>{speciesStallions.length}</strong> sementales en la campaña <strong>{activeCampaign}</strong>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span>
              Autorizados: {authCounts.autorizados}
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block"></span>
              Pendientes: {authCounts.pendientes}
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block"></span>
              No Autorizados: {authCounts.noAutorizados}
            </span>
          </div>
        </div>
      </div>

      {/* Modal */}
      {isModalOpen && (
        <StallionModal
          stallion={liveSelectedStallion}
          defaultType={defaultModalType}
          lockedTipo={selectedType !== 'TODOS'}
          initialTab={modalInitialTab}
          owners={owners}
          allStallions={allStallions.length > 0 ? allStallions : stallions}
          animals={animals}
          movements={movements}
          activeCampaign={activeCampaign}
          currentUser={currentUser}
          onClose={() => setIsModalOpen(false)}
          onSave={(st) => {
            onSaveStallion(st);
            setIsModalOpen(false);
          }}
          onRegisterMovement={onRegisterMovement}
          onUpdateMovement={onUpdateMovement}
          onDeleteMovement={onDeleteMovement}
          onLinkDocumentToOthers={onLinkDocumentToOthers}
        />
      )}
    </div>
  );
};

interface StallionModalProps {
  stallion: Stallion | null;
  defaultType: AnimalType;
  lockedTipo?: boolean;
  initialTab?: 'DATOS' | 'DOCUMENTOS' | 'ANOTACIONES' | 'MOVIMIENTOS';
  owners: Owner[];
  allStallions: Stallion[];
  animals: Animal[];
  movements?: Movement[];
  activeCampaign: string;
  currentUser?: User;
  onClose: () => void;
  onSave: (st: Stallion) => void;
  onRegisterMovement?: (stallion: Stallion) => void;
  onUpdateMovement?: (movement: Movement) => Promise<void> | void;
  onDeleteMovement?: (movementId: string) => Promise<void> | void;
  onLinkDocumentToOthers?: (doc: AnimalDocument, ownerName: string, stallionId: string) => void;
}

const StallionModal: React.FC<StallionModalProps> = ({
  stallion,
  defaultType,
  lockedTipo = false,
  initialTab = 'DATOS',
  owners,
  allStallions,
  animals,
  movements = [],
  activeCampaign,
  currentUser,
  onClose,
  onSave,
  onRegisterMovement,
  onUpdateMovement,
  onDeleteMovement,
  onLinkDocumentToOthers,
}) => {
  React.useEffect(() => {
    return acquireBodyScrollLock();
  }, []);

  const isReadOnly = currentUser?.rol !== 'ADMINISTRADOR';
  const isEditing = Boolean(stallion);
  const draftStallionId = useMemo(
    () => stallion?.id || `sta-${Date.now()}`,
    [stallion?.id]
  );

  const [activeTab, setActiveTab] = useState<'DATOS' | 'DOCUMENTOS' | 'ANOTACIONES' | 'MOVIMIENTOS'>(
    stallion ? initialTab : 'DATOS'
  );
  const [tipo, setTipo] = useState<AnimalType>(stallion?.tipo || defaultType);
  const campana = stallion?.campana || activeCampaign;
  const hasEditedCodeRef = useRef(Boolean(stallion?.plazaNumero));
  const [plazaNumero, setPlazaNumero] = useState(
    stallion?.plazaNumero ||
      getNextStallionCode(allStallions, campana, (stallion?.tipo || defaultType) === 'BOVINO' ? 'SEMB' : 'SEM')
  );
  const [nombre, setNombre] = useState(stallion?.nombre || '');
  const [propietario, setPropietario] = useState(stallion?.propietario || '');
  const [isOwnerDropdownOpen, setIsOwnerDropdownOpen] = useState(false);
  const uelnInputRef = useRef<HTMLInputElement>(null);
  const nombreInputRef = useRef<HTMLInputElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const [chip, setChip] = useState(stallion?.identificacionChip || '');
  const [ueln, setUeln] = useState(() => {
    const rawUeln = (stallion?.ueln || '').trim().toUpperCase();
    const rawChip = (stallion?.identificacionChip || '').trim().toUpperCase();
    return rawUeln && rawUeln !== rawChip ? stallion?.ueln || '' : '';
  });
  const [fechaNacimiento, setFechaNacimiento] = useState(stallion?.fechaNacimiento || '');
  const [capa, setCapa] = useState(stallion?.capa || (tipo === 'BOVINO' ? 'CÁRDENA' : 'CASTAÑO'));
  const [estadoAprobacion, setEstadoAprobacion] = useState<'AUTORIZADO' | 'PENDIENTE_VALORACION' | 'NO_AUTORIZADO'>(
    stallion?.estadoAprobacion || 'AUTORIZADO'
  );
  const [estadoPresencia, setEstadoPresencia] = useState<'DENTRO' | 'FUERA'>(
    stallion?.estadoPresencia || 'DENTRO'
  );
  const [fechaEntradaMarisma, setFechaEntradaMarisma] = useState(stallion?.fechaEntradaMarisma || '');
  const [fechaSalidaMarisma, setFechaSalidaMarisma] = useState(stallion?.fechaSalidaMarisma || '');
  const [observaciones, setObservaciones] = useState(stallion?.observaciones || '');

  // Documentos y Anotaciones (igual que en AnimalModal)
  const [documentos, setDocumentos] = useState<AnimalDocument[]>(stallion?.documentos || []);
  const [anotaciones, setAnotaciones] = useState<Annotation[]>(stallion?.anotaciones || []);
  const [newDocTipo, setNewDocTipo] = useState<AnimalDocument['tipo']>('PASAPORTE_DIE');
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [viewingDoc, setViewingDoc] = useState<DocumentToView | null>(null);
  const unsavedDocUrlsRef = useRef<Set<string>>(new Set());

  const [newNoteText, setNewNoteText] = useState('');
  const [newNoteCategoria, setNewNoteCategoria] = useState<Annotation['categoria']>('REVISION');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');
  const [editingNoteCategoria, setEditingNoteCategoria] = useState<Annotation['categoria']>('REVISION');

  // Edición/eliminación del último movimiento
  const [editingMovementId, setEditingMovementId] = useState<string | null>(null);
  const [editMovDraft, setEditMovDraft] = useState<Movement | null>(null);
  const [isProcessingMovement, setIsProcessingMovement] = useState(false);

  // Sincronizar si el semental en vivo se actualiza tras registrar/editar un movimiento
  useEffect(() => {
    if (!stallion) return;
    setEstadoPresencia(stallion.estadoPresencia || 'DENTRO');
    setFechaEntradaMarisma(stallion.fechaEntradaMarisma || '');
    setFechaSalidaMarisma(stallion.fechaSalidaMarisma || '');
    if (stallion.plazaNumero) setPlazaNumero(stallion.plazaNumero);
    setDocumentos(stallion.documentos || []);
    setAnotaciones(stallion.anotaciones || []);
  }, [stallion]);

  // Actualizar código correlativo al cambiar especie en modo creación si no se editó manualmente
  const handleSelectTipo = (newTipo: AnimalType) => {
    setTipo(newTipo);
    if (!isEditing && !hasEditedCodeRef.current) {
      setPlazaNumero(getNextStallionCode(allStallions, campana, newTipo === 'BOVINO' ? 'SEMB' : 'SEM'));
    }
  };

  // Movimientos del semental ordenados del más reciente al más antiguo
  const stallionMovements = useMemo(() => {
    if (!stallion) return [];
    const cleanCode = (stallion.plazaNumero || '').trim().toUpperCase();
    const cleanChipMov = (stallion.identificacionChip || '').trim().toUpperCase();
    return movements
      .filter((m) => {
        if (m.animalId === stallion.id) return true;
        if (m.campana && m.campana !== campana) return false;
        const mPlaza = (m.plazaNumero || '').trim().toUpperCase();
        if (cleanCode && mPlaza === cleanCode) return true;
        if (cleanChipMov && /^SEM/i.test(mPlaza) && (m.identificacion1 || '').trim().toUpperCase() === cleanChipMov) {
          return true;
        }
        return false;
      })
      .sort((a, b) => {
        const diff = new Date(b.fecha).getTime() - new Date(a.fecha).getTime();
        if (diff !== 0) return diff;
        return String(b.id).localeCompare(String(a.id));
      });
  }, [movements, stallion, campana]);

  const cleanupUnsavedDocUrl = async (url?: string) => {
    if (!url || !unsavedDocUrlsRef.current.has(url)) return;
    unsavedDocUrlsRef.current.delete(url);
    const filename = url.split('?')[0].split('/').pop();
    if (!filename) return;
    try {
      await ApiService.deleteOrphanDocument(filename);
    } catch (err) {
      console.warn('No se pudo eliminar archivo temporal de R2:', err);
    }
  };

  const handleClose = async () => {
    const pendingUrls = Array.from(unsavedDocUrlsRef.current);
    unsavedDocUrlsRef.current.clear();
    for (const url of pendingUrls) {
      const filename = url.split('?')[0].split('/').pop();
      if (filename) {
        void ApiService.deleteOrphanDocument(filename).catch(() => {});
      }
    }
    onClose();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    const validType =
      ['application/pdf', 'image/jpeg', 'image/png'].includes(file.type) ||
      lowerName.endsWith('.pdf') ||
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg') ||
      lowerName.endsWith('.png');

    if (!validType) {
      setUploadError('Sólo se permiten archivos PDF, JPG o PNG.');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setUploadError('El archivo excede el límite de 25 MB permitido.');
      return;
    }

    setUploadError('');
    setIsUploadingDoc(true);
    try {
      const res = await ApiService.uploadStallionDocument(
        draftStallionId,
        file,
        newDocTipo,
        file.name,
        false
      );
      if (res.document?.url) {
        unsavedDocUrlsRef.current.add(res.document.url);
      }
      setDocumentos((prev) => [res.document, ...prev]);
      dialogService.showSuccess(
        `El documento "${file.name}" se ha subido a la nube (R2) y adjuntado a la ficha del semental.`,
        'Documento Adjuntado'
      );
    } catch (err: any) {
      const msg = err?.message || 'No se pudo subir el documento a R2.';
      setUploadError(msg);
      dialogService.showError(msg, 'Error al subir documento');
    } finally {
      setIsUploadingDoc(false);
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    const doc = documentos.find((d) => d.id === docId);
    if (!doc) return;
    const confirmed = await dialogService.confirm({
      title: 'Eliminar Documento',
      message: `¿Está seguro de que desea eliminar el documento "${doc.nombre || 'adjunto'}"?`,
      isDestructive: true,
      confirmText: 'Eliminar',
    });
    if (!confirmed) return;

    if (doc.url && unsavedDocUrlsRef.current.has(doc.url)) {
      await cleanupUnsavedDocUrl(doc.url);
    }
    setDocumentos((prev) => prev.filter((d) => d.id !== docId));
  };

  const handleDownloadDocument = (doc: AnimalDocument) => {
    if (doc.url) {
      const a = document.createElement('a');
      const downloadEndpoint = `${doc.url}${doc.url.includes('?') ? '&' : '?'}download=1&name=${encodeURIComponent(doc.nombre)}`;
      a.href = apiClient.getAuthenticatedUrl(downloadEndpoint);
      a.target = '_blank';
      a.download = doc.nombre;
      a.click();
    } else if (doc.fileData) {
      const a = document.createElement('a');
      a.href = doc.fileData;
      a.download = doc.nombre;
      a.click();
    }
  };

  const handleAddAnnotation = () => {
    if (!newNoteText.trim()) return;
    const newNote: Annotation = {
      id: `note-${Date.now()}`,
      fecha: new Date().toLocaleDateString('es-ES'),
      autor: currentUser?.nombreCompleto || 'Guarda / Técnico',
      categoria: newNoteCategoria,
      texto: newNoteText.trim().toUpperCase(),
    };
    setAnotaciones((prev) => [newNote, ...prev]);
    setNewNoteText('');
  };

  const handleDeleteAnnotation = async (noteId: string) => {
    const confirmed = await dialogService.confirm({
      title: 'Eliminar Anotación',
      message: '¿Está seguro de que desea eliminar esta anotación del cuaderno de campo?',
      isDestructive: true,
      confirmText: 'Eliminar',
    });
    if (!confirmed) return;
    if (editingNoteId === noteId) {
      setEditingNoteId(null);
      setEditingNoteText('');
    }
    setAnotaciones((prev) => prev.filter((n) => n.id !== noteId));
  };

  const handleStartEditAnnotation = (note: Annotation) => {
    setEditingNoteId(note.id);
    setEditingNoteText(note.texto);
    setEditingNoteCategoria(note.categoria);
  };

  const handleCancelEditAnnotation = () => {
    setEditingNoteId(null);
    setEditingNoteText('');
  };

  const handleSaveEditAnnotation = () => {
    if (!editingNoteId || !editingNoteText.trim()) return;
    setAnotaciones((prev) =>
      prev.map((n) =>
        n.id === editingNoteId
          ? {
              ...n,
              categoria: editingNoteCategoria,
              texto: editingNoteText.trim().toUpperCase(),
            }
          : n
      )
    );
    setEditingNoteId(null);
    setEditingNoteText('');
  };

  const handleStartEditLatestMovement = (mov: Movement) => {
    setEditingMovementId(mov.id);
    setEditMovDraft({ ...mov });
  };

  const handleCancelEditLatestMovement = () => {
    setEditingMovementId(null);
    setEditMovDraft(null);
  };

  const handleSaveEditLatestMovement = async () => {
    if (!editMovDraft || !onUpdateMovement) return;
    if (!editMovDraft.fecha?.trim()) {
      dialogService.showWarning('La fecha del movimiento es obligatoria.', 'Campo Obligatorio');
      return;
    }
    setIsProcessingMovement(true);
    try {
      await onUpdateMovement(editMovDraft);
      setEditingMovementId(null);
      setEditMovDraft(null);
      setEstadoPresencia(editMovDraft.tipoMovimiento === 'SALIDA' ? 'FUERA' : 'DENTRO');
    } finally {
      setIsProcessingMovement(false);
    }
  };

  const handleDeleteLatestMovement = async (mov: Movement) => {
    if (!onDeleteMovement) return;
    const confirmed = await dialogService.confirm({
      title: 'Eliminar Último Movimiento',
      type: 'warning',
      message:
        `¿Está seguro de que desea eliminar el último movimiento (${mov.tipoMovimiento} del ${formatDateDDMMYY(
          mov.fecha
        )})?\n\n` +
        `El estado de presencia del semental se revertirá automáticamente al movimiento anterior (o En Marisma si no quedan movimientos previos).`,
      confirmText: 'Sí, eliminar movimiento',
      cancelText: 'Cancelar',
    });
    if (!confirmed) return;

    setIsProcessingMovement(true);
    try {
      await onDeleteMovement(mov.id);
      setEditingMovementId(null);
      setEditMovDraft(null);
    } finally {
      setIsProcessingMovement(false);
    }
  };

  const handleCodeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    hasEditedCodeRef.current = true;
    const pref = tipo === 'BOVINO' ? 'SEMB' : 'SEM';
    let raw = e.target.value.toUpperCase().replace(/\s+/g, '');
    if (!raw.startsWith(pref)) {
      const cleaned = raw.replace(/^(SEMB|SEM|S|E|M|B)/, '').replace(/[^0-9A-Z]/g, '');
      raw = `${pref}${cleaned}`;
    } else {
      const rest = raw.slice(pref.length).replace(/[^0-9A-Z]/g, '');
      raw = `${pref}${rest}`;
    }
    setPlazaNumero(raw);
  };

  const handleCodeBlur = () => {
    const pref = tipo === 'BOVINO' ? 'SEMB' : 'SEM';
    const match = plazaNumero.trim().toUpperCase().match(/^(SEMB|SEM)(\d+)$/);
    if (match) {
      const num = parseInt(match[2], 10);
      if (!isNaN(num)) {
        setPlazaNumero(`${pref}${String(num).padStart(2, '0')}`);
      }
    }
  };

  // Propietarios filtrados por la campaña del semental y desduplicados
  const campaignOwners = React.useMemo(() => {
    const list = owners.filter((o) => !o.campana || o.campana === campana);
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
  }, [owners, campana]);

  // Normalización del identificador microchip / crotal
  const cleanChip = (chip || '').trim().toUpperCase();
  const isChipValid = Boolean(isEditing || cleanChip.length >= 4);

  // 1. Control de duplicados en la campaña actual entre sementales
  const duplicateStallionInCurrentCampaign = useMemo(() => {
    if (isEditing || !cleanChip || cleanChip.length < 4) return null;
    return (
      allStallions.find(
        (s) =>
          s.campana === campana &&
          s.id !== stallion?.id &&
          (s.identificacionChip || '').trim().toUpperCase() === cleanChip
      ) || null
    );
  }, [allStallions, cleanChip, campana, isEditing, stallion]);

  // 2. Control de duplicados en la campaña actual entre animales del censo
  const duplicateAnimalInCurrentCampaign = useMemo(() => {
    if (isEditing || !cleanChip || cleanChip.length < 4) return null;
    return (
      animals.find(
        (a) =>
          a.campana === campana &&
          !a.esPlazaVacante &&
          (a.identificacion1 || '').trim().toUpperCase() === cleanChip
      ) || null
    );
  }, [animals, cleanChip, campana, isEditing]);

  // 3. Búsqueda de semental en histórico de otras campañas
  const historicalStallionMatch = useMemo(() => {
    if (isEditing || !cleanChip || cleanChip.length < 4) return null;
    if (duplicateStallionInCurrentCampaign || duplicateAnimalInCurrentCampaign) return null;
    return (
      allStallions.find(
        (s) =>
          s.campana !== campana &&
          s.id !== stallion?.id &&
          (s.identificacionChip || '').trim().toUpperCase() === cleanChip
      ) || null
    );
  }, [allStallions, cleanChip, campana, isEditing, duplicateStallionInCurrentCampaign, duplicateAnimalInCurrentCampaign, stallion]);

  // 4. Búsqueda en censo de animales (en caso de que estuviera registrado como animal general)
  const historicalAnimalMatch = useMemo(() => {
    if (isEditing || !cleanChip || cleanChip.length < 4) return null;
    if (duplicateStallionInCurrentCampaign || duplicateAnimalInCurrentCampaign || historicalStallionMatch) return null;
    return (
      animals.find(
        (a) =>
          a.campana !== campana &&
          !a.esPlazaVacante &&
          (a.identificacion1 || '').trim().toUpperCase() === cleanChip
      ) || null
    );
  }, [animals, cleanChip, campana, isEditing, duplicateStallionInCurrentCampaign, duplicateAnimalInCurrentCampaign, historicalStallionMatch]);

  const isStallionFormUnlocked = Boolean(
    isEditing || (isChipValid && !duplicateStallionInCurrentCampaign && !duplicateAnimalInCurrentCampaign)
  );

  const isChipEqualToUeln = Boolean(
    chip.trim() &&
      ueln.trim() &&
      chip.trim().replace(/\s+/g, '').toUpperCase() ===
        ueln.trim().replace(/\s+/g, '').toUpperCase()
  );

  // Manejador de carga de datos desde semental histórico
  const handleLoadHistoricalStallion = (st: Stallion) => {
    if (st.nombre) setNombre(st.nombre);
    if (st.tipo) setTipo(st.tipo);
    if (st.capa) setCapa(st.capa);
    if (st.fechaNacimiento) setFechaNacimiento(st.fechaNacimiento);
    const histUeln = (st.ueln || '').trim().toUpperCase();
    const histChip = (st.identificacionChip || '').trim().toUpperCase();
    if (histUeln && histUeln !== histChip) setUeln(st.ueln || '');
    if (st.observaciones) setObservaciones(st.observaciones);
    if (st.propietario) {
      const matchOwner = campaignOwners.find(
        (o) => o.nombreCompleto.trim().toUpperCase() === st.propietario.trim().toUpperCase()
      );
      if (matchOwner) {
        setPropietario(matchOwner.nombreCompleto);
      }
    }
  };

  // Manejador de carga de datos desde animal histórico
  const handleLoadHistoricalAnimal = (anim: Animal) => {
    if (anim.nombreAnimal) setNombre(anim.nombreAnimal);
    if (anim.tipo) setTipo(anim.tipo);
    if (anim.capa) setCapa(anim.capa);
    if (anim.fechaNacimiento) setFechaNacimiento(anim.fechaNacimiento);
    if (anim.identificacion2) setUeln(anim.identificacion2);
    if (anim.propietario) {
      const matchOwner = campaignOwners.find(
        (o) => o.nombreCompleto.trim().toUpperCase() === anim.propietario.trim().toUpperCase()
      );
      if (matchOwner) {
        setPropietario(matchOwner.nombreCompleto);
      }
    }
  };

  // Autocarga de datos al detectar histórico
  useEffect(() => {
    if (!isEditing && isChipValid && isStallionFormUnlocked) {
      if (historicalStallionMatch && (!nombre || nombre === historicalStallionMatch.nombre)) {
        handleLoadHistoricalStallion(historicalStallionMatch);
      } else if (historicalAnimalMatch && (!nombre || nombre === historicalAnimalMatch.nombreAnimal)) {
        handleLoadHistoricalAnimal(historicalAnimalMatch);
      }
    }
  }, [historicalStallionMatch, historicalAnimalMatch, isChipValid, isStallionFormUnlocked, isEditing]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    if (!isStallionFormUnlocked) return;

    const cleanCode = plazaNumero.trim().toUpperCase();
    if (!cleanCode || !cleanCode.startsWith('SEM') || cleanCode.length < 4) {
      dialogService.showWarning(
        `El código interno del semental es obligatorio y debe empezar por ${tipo === 'BOVINO' ? 'SEMB' : 'SEM'} (ej. ${tipo === 'BOVINO' ? 'SEMB01' : 'SEM01'}).`,
        'Código de Semental Inválido'
      );
      setActiveTab('DATOS');
      return;
    }

    const duplicateCode = allStallions.find(
      (s) =>
        s.campana === campana &&
        s.id !== stallion?.id &&
        (s.plazaNumero || '').trim().toUpperCase() === cleanCode
    );
    if (duplicateCode) {
      dialogService.showWarning(
        `El código "${cleanCode}" ya está asignado al semental "${duplicateCode.nombre}" en la campaña ${campana}.`,
        'Código Duplicado'
      );
      setActiveTab('DATOS');
      return;
    }

    if (duplicateStallionInCurrentCampaign) {
      dialogService.showWarning(
        `El identificador ya está asignado al semental "${duplicateStallionInCurrentCampaign.nombre}" en esta campaña.`,
        'Semental Duplicado'
      );
      setActiveTab('DATOS');
      return;
    }
    if (duplicateAnimalInCurrentCampaign) {
      dialogService.showWarning(
        `El identificador ya pertenece al animal "${duplicateAnimalInCurrentCampaign.nombreAnimal}" en esta campaña.`,
        'Identificador en Uso'
      );
      setActiveTab('DATOS');
      return;
    }
    if (isChipEqualToUeln) {
      dialogService.showWarning(
        tipo === 'BOVINO'
          ? 'El Crotal Oficial (Identificación 1) y el código DIIA (Identificación 2) no pueden ser iguales.'
          : 'El Microchip (Identificación 1) y el UELN / Pasaporte (Identificación 2) no pueden ser iguales.',
        'Identificadores Duplicados'
      );
      setActiveTab('DATOS');
      return;
    }
    if (!propietario.trim() || !chip.trim()) {
      dialogService.showWarning('Identificación y propietario son obligatorios.', 'Campos Obligatorios');
      setActiveTab('DATOS');
      return;
    }

    unsavedDocUrlsRef.current.clear();

    const saved: Stallion = {
      id: draftStallionId,
      tipo,
      campana,
      plazaNumero: cleanCode,
      nombre: nombre.trim().toUpperCase(),
      propietario: propietario.trim().toUpperCase(),
      identificacionChip: chip.trim().toUpperCase(),
      ueln: ueln.trim().toUpperCase(),
      fechaNacimiento: fechaNacimiento.trim(),
      capa: capa.trim().toUpperCase(),
      estadoAprobacion,
      estadoPresencia,
      fechaEntradaMarisma: fechaEntradaMarisma || undefined,
      fechaSalidaMarisma: fechaSalidaMarisma || undefined,
      observaciones: observaciones.trim().toUpperCase(),
      documentos,
      anotaciones,
    };
    onSave(saved);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overscroll-contain">
      <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-gray-200">
        {/* Header */}
        <div className="bg-[#0b5333] text-white px-5 sm:px-6 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Award className="w-5 h-5 text-amber-300 shrink-0" />
            <h2 className="text-base sm:text-lg font-bold">
              {stallion
                ? `Ficha Semental: ${stallion.nombre || stallion.plazaNumero || 'Sin nombre'}`
                : `Nuevo Semental Reproductor (${tipo === 'BOVINO' ? 'Toro Bovino' : 'Caballo Equino'})`}
            </h2>
            {stallion && (
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                  estadoPresencia === 'FUERA'
                    ? 'bg-amber-400/20 text-amber-100 border-amber-300/40'
                    : 'bg-emerald-400/20 text-emerald-100 border-emerald-300/40'
                }`}
              >
                {estadoPresencia === 'FUERA' ? '🟡 Fuera' : '🟢 En Marisma'}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800/50 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs Bar (Idéntica a AnimalModal) */}
        <div className="flex border-b border-gray-200 bg-gray-50 px-5 pt-2 gap-2 overflow-x-auto text-xs sm:text-sm font-semibold shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('DATOS')}
            className={`py-2 px-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === 'DATOS'
                ? 'border-emerald-700 text-emerald-900 bg-white rounded-t-lg shadow-xs'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <span>📋 Datos del Semental</span>
          </button>

          <button
            type="button"
            disabled={!isStallionFormUnlocked}
            onClick={() => setActiveTab('DOCUMENTOS')}
            className={`py-2 px-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
              !isStallionFormUnlocked
                ? 'opacity-40 cursor-not-allowed border-transparent text-gray-400'
                : activeTab === 'DOCUMENTOS'
                ? 'border-emerald-700 text-emerald-900 bg-white rounded-t-lg shadow-xs cursor-pointer'
                : 'border-transparent text-gray-500 hover:text-gray-900 cursor-pointer'
            }`}
          >
            <FileText className="w-4 h-4 text-blue-600" />
            <span>Documentos ({documentos.length})</span>
          </button>

          <button
            type="button"
            disabled={!isStallionFormUnlocked}
            onClick={() => setActiveTab('ANOTACIONES')}
            className={`py-2 px-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
              !isStallionFormUnlocked
                ? 'opacity-40 cursor-not-allowed border-transparent text-gray-400'
                : activeTab === 'ANOTACIONES'
                ? 'border-emerald-700 text-emerald-900 bg-white rounded-t-lg shadow-xs cursor-pointer'
                : 'border-transparent text-gray-500 hover:text-gray-900 cursor-pointer'
            }`}
          >
            <MessageSquare className="w-4 h-4 text-emerald-600" />
            <span>Anotaciones ({anotaciones.length})</span>
          </button>

          {isEditing && (
            <button
              type="button"
              disabled={!isStallionFormUnlocked}
              onClick={() => setActiveTab('MOVIMIENTOS')}
              className={`py-2 px-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                !isStallionFormUnlocked
                  ? 'opacity-40 cursor-not-allowed border-transparent text-gray-400'
                  : activeTab === 'MOVIMIENTOS'
                  ? 'border-emerald-700 text-emerald-900 bg-white rounded-t-lg shadow-xs cursor-pointer'
                  : 'border-transparent text-gray-500 hover:text-gray-900 cursor-pointer'
              }`}
            >
              <History className="w-4 h-4 text-amber-600" />
              <span>Entradas/Salidas ({stallionMovements.length})</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5 text-xs sm:text-sm overflow-y-auto overscroll-contain flex-1">
          {activeTab === 'DATOS' && (
            <div className="space-y-5">
              {/* BLOQUE 1: IDENTIFICACIÓN OFICIAL */}
              <div className="p-4 bg-slate-50 border-2 border-emerald-500/30 rounded-xl space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-950">
                    {tipo === 'BOVINO'
                      ? '1. Identificación Oficial (Código, Crotal y DIIA)'
                      : '1. Identificación Oficial (Código, Microchip y UELN)'}
                  </span>
                  {!isEditing && (
                    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                      Paso 1: Identificador Obligatorio
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                  <div>
                    <label htmlFor="stallion-codigo" className="block text-xs font-bold text-gray-700 mb-1 sm:whitespace-nowrap">
                      Código Semental *
                    </label>
                    {(() => {
                      const clean = plazaNumero.trim().toUpperCase();
                      const duplicateCode = allStallions.find(
                        (s) =>
                          s.campana === campana &&
                          s.id !== stallion?.id &&
                          (s.plazaNumero || '').trim().toUpperCase() === clean
                      );
                      const isDuplicateCode = Boolean(duplicateCode && clean);

                      return (
                        <>
                          <input
                            id="stallion-codigo"
                            type="text"
                            disabled={isReadOnly || !isStallionFormUnlocked}
                            value={plazaNumero}
                            onChange={handleCodeChange}
                            onBlur={handleCodeBlur}
                            placeholder={tipo === 'BOVINO' ? 'SEMB01' : 'SEM01'}
                            className={`w-full text-sm px-3.5 py-2.5 border rounded-lg font-mono font-bold uppercase transition-colors placeholder:text-gray-400 placeholder:font-normal placeholder:normal-case focus-visible:outline-none focus-visible:ring-2 disabled:bg-gray-100 disabled:text-gray-400 disabled:opacity-60 disabled:cursor-not-allowed ${
                              isDuplicateCode
                                ? 'border-rose-500 bg-rose-50 text-rose-900 focus-visible:ring-rose-500'
                                : 'border-gray-300 bg-white text-gray-900 focus-visible:ring-emerald-500'
                            }`}
                            required
                          />
                          {isDuplicateCode ? (
                            <span className="text-[11px] text-rose-600 font-bold flex items-center gap-1 mt-1">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              Código ya usado por &quot;{duplicateCode?.nombre}&quot;.
                            </span>
                          ) : (
                            <span className="text-[10px] text-gray-500 block mt-0.5">
                              No computa plaza en el censo.
                            </span>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  <div>
                    <label htmlFor="stallion-identificacion1" className="block text-xs font-bold text-gray-700 mb-1 sm:whitespace-nowrap">
                      {tipo === 'BOVINO'
                        ? 'Crotal Oficial (ID 1) *'
                        : 'Microchip Semental (ID 1) *'}
                    </label>
                    <input
                      id="stallion-identificacion1"
                      name="identificacion1"
                      type="text"
                      spellCheck={false}
                      autoComplete="off"
                      disabled={isReadOnly}
                      value={chip}
                      onChange={(e) => setChip(e.target.value.toUpperCase())}
                      placeholder={tipo === 'BOVINO' ? 'EJ. ES012104000999...' : 'EJ. 724019010080788'}
                      className={`w-full text-sm px-3.5 py-2.5 border rounded-lg font-mono font-bold tracking-wider uppercase transition-colors placeholder:text-gray-400 placeholder:font-normal placeholder:tracking-normal placeholder:normal-case focus-visible:outline-none focus-visible:ring-2 disabled:bg-gray-100 disabled:text-gray-600 ${
                        duplicateStallionInCurrentCampaign || duplicateAnimalInCurrentCampaign
                          ? 'border-rose-500 bg-rose-50 text-rose-900 focus-visible:ring-rose-500'
                          : historicalStallionMatch || historicalAnimalMatch
                          ? 'border-emerald-600 bg-emerald-50/50 text-gray-900 focus-visible:ring-emerald-600'
                          : isChipValid
                          ? 'border-emerald-500 bg-white text-gray-900 focus-visible:ring-emerald-500'
                          : 'border-gray-300 bg-white text-gray-900 focus-visible:ring-emerald-500'
                      }`}
                      required
                      autoFocus={!isEditing}
                    />
                  </div>

                  <div>
                    <label htmlFor="stallion-identificacion2" className="block text-xs font-bold text-gray-700 mb-1 sm:whitespace-nowrap">
                      {tipo === 'BOVINO'
                        ? 'Código DIIA (ID 2)'
                        : 'UELN / Pasaporte (ID 2)'}
                    </label>
                    <input
                      ref={uelnInputRef}
                      id="stallion-identificacion2"
                      name="identificacion2"
                      type="text"
                      disabled={isReadOnly || !isStallionFormUnlocked}
                      value={ueln}
                      onChange={(e) => setUeln(e.target.value.toUpperCase())}
                      onKeyDown={(e) => {
                        if (e.key === 'Tab' && !e.shiftKey && isStallionFormUnlocked) {
                          e.preventDefault();
                          setIsOwnerDropdownOpen(true);
                        }
                      }}
                      placeholder={tipo === 'BOVINO' ? 'EJ. 1234567890' : 'EJ. 724901000121842'}
                      className={`w-full text-sm px-3.5 py-2.5 border rounded-lg font-mono font-semibold uppercase placeholder:normal-case placeholder:text-gray-400 placeholder:font-normal focus-visible:outline-none focus-visible:ring-2 disabled:bg-gray-100 disabled:text-gray-400 disabled:opacity-60 disabled:cursor-not-allowed ${
                        isChipEqualToUeln
                          ? 'border-rose-500 bg-rose-50 text-rose-900 focus-visible:ring-rose-500'
                          : 'border-gray-300 bg-white text-gray-900 focus-visible:ring-emerald-500'
                      }`}
                    />
                  </div>
                </div>

            {isChipEqualToUeln && (
              <div className="text-xs text-rose-800 bg-rose-50 p-3 rounded-lg border border-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <p className="font-bold">
                  {tipo === 'BOVINO'
                    ? 'El Crotal Oficial (Identificación 1) y el código DIIA (Identificación 2) no pueden ser iguales.'
                    : 'El Microchip (Identificación 1) y el UELN / Pasaporte (Identificación 2) no pueden ser iguales.'}
                </p>
              </div>
            )}

            {/* Ayuda si aún no se ha ingresado un chip válido */}
            {!isEditing && !isChipValid && (
              <p className="text-[11px] text-amber-800 bg-amber-50 p-2.5 rounded-lg border border-amber-200 flex items-start gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  Introduzca el {tipo === 'BOVINO' ? 'Crotal Oficial' : 'Microchip'} (mínimo 4 caracteres) para comprobar si existe en otras campañas y activar el resto del formulario.
                </span>
              </p>
            )}

            {/* Alerta de duplicado en la campaña activa (como semental) */}
            {duplicateStallionInCurrentCampaign && (
              <div className="text-xs text-rose-800 bg-rose-50 p-3 rounded-lg border border-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <div className="space-y-0.5">
                  <p className="font-bold">¡Semental ya registrado en esta campaña ({campana})!</p>
                  <p className="text-[11px] text-rose-700">
                    Pertenece a: <strong>{duplicateStallionInCurrentCampaign.propietario}</strong> · Nombre: <strong>{duplicateStallionInCurrentCampaign.nombre}</strong>. No se permiten duplicados en la misma campaña.
                  </p>
                </div>
              </div>
            )}

            {/* Alerta de duplicado en la campaña activa (como animal del censo) */}
            {!duplicateStallionInCurrentCampaign && duplicateAnimalInCurrentCampaign && (
              <div className="text-xs text-rose-800 bg-rose-50 p-3 rounded-lg border border-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <div className="space-y-0.5">
                  <p className="font-bold">¡Microchip ya asignado a un animal del censo en esta campaña ({campana})!</p>
                  <p className="text-[11px] text-rose-700">
                    Animal: <strong>{duplicateAnimalInCurrentCampaign.nombreAnimal}</strong> · Ganadero: <strong>{duplicateAnimalInCurrentCampaign.propietario}</strong> (Plaza {duplicateAnimalInCurrentCampaign.plazaNumero}).
                  </p>
                </div>
              </div>
            )}

            {/* Coincidencia con semental histórico */}
            {!duplicateStallionInCurrentCampaign && !duplicateAnimalInCurrentCampaign && historicalStallionMatch && (
              <div className="text-xs text-emerald-900 bg-emerald-50/80 p-3 rounded-lg border border-emerald-300 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold flex items-center gap-1.5 text-emerald-900">
                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                    ¡Semental encontrado en histórico (Campaña {historicalStallionMatch.campana})!
                  </span>
                  <button
                    type="button"
                    onClick={() => handleLoadHistoricalStallion(historicalStallionMatch)}
                    className="text-[11px] font-bold px-2 py-0.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded transition shadow-xs"
                  >
                    Recargar Datos
                  </button>
                </div>
                <p className="text-[11px] text-emerald-800">
                  Datos recuperados: <strong>{historicalStallionMatch.nombre}</strong> ({historicalStallionMatch.capa}). Propietario anterior: <em>{historicalStallionMatch.propietario}</em>. El formulario ha sido activado para que pueda revisar o modificar los datos.
                </p>
              </div>
            )}

            {/* Coincidencia con animal histórico del censo */}
            {!duplicateStallionInCurrentCampaign && !duplicateAnimalInCurrentCampaign && !historicalStallionMatch && historicalAnimalMatch && (
              <div className="text-xs text-emerald-900 bg-emerald-50/80 p-3 rounded-lg border border-emerald-300 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold flex items-center gap-1.5 text-emerald-900">
                    <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                    ¡Animal localizado en censo histórico (Campaña {historicalAnimalMatch.campana})!
                  </span>
                  <button
                    type="button"
                    onClick={() => handleLoadHistoricalAnimal(historicalAnimalMatch)}
                    className="text-[11px] font-bold px-2 py-0.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded transition shadow-xs"
                  >
                    Recargar Datos
                  </button>
                </div>
                <p className="text-[11px] text-emerald-800">
                  Datos cargados: <strong>{historicalAnimalMatch.nombreAnimal}</strong> ({historicalAnimalMatch.capa}). Propietario anterior: <em>{historicalAnimalMatch.propietario}</em>.
                </p>
              </div>
            )}

            {/* Chip nuevo válido */}
            {!duplicateStallionInCurrentCampaign && !duplicateAnimalInCurrentCampaign && !historicalStallionMatch && !historicalAnimalMatch && isChipValid && !isEditing && (
              <p className="text-[11px] text-emerald-700 flex items-center gap-1.5 font-medium">
                <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                {tipo === 'BOVINO' ? 'Crotal' : 'Microchip'} nuevo sin duplicados · Formulario desbloqueado para nuevo registro.
              </p>
            )}
          </div>

          {/* RESTO DE CAMPOS DEL SEMENTAL: BLOQUEADOS HASTA VALIDAR IDENTIFICACIÓN 1 */}
          <fieldset
            disabled={isReadOnly || !isStallionFormUnlocked}
            className={`space-y-4 transition-opacity ${
              !isStallionFormUnlocked ? 'opacity-40 pointer-events-none select-none' : ''
            }`}
          >
            {/* Selector de especie únicamente cuando se accede desde vista 'TODOS' */}
            {!lockedTipo && (
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Especie de Semental *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isReadOnly || !isStallionFormUnlocked}
                    onClick={() => handleSelectTipo('EQUINO')}
                    className={`py-2 px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-2 transition ${
                      tipo === 'EQUINO'
                        ? 'bg-amber-100 text-amber-950 border-amber-400 ring-2 ring-amber-400'
                        : 'bg-gray-50 text-gray-600 border-gray-300 hover:bg-gray-100'
                    }`}
                  >
                    <span className="text-base">🐎</span>
                    <span>Equino (Caballo)</span>
                  </button>

                  <button
                    type="button"
                    disabled={isReadOnly || !isStallionFormUnlocked}
                    onClick={() => handleSelectTipo('BOVINO')}
                    className={`py-2 px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-2 transition ${
                      tipo === 'BOVINO'
                        ? 'bg-emerald-100 text-emerald-950 border-emerald-500 ring-2 ring-emerald-500'
                        : 'bg-gray-50 text-gray-600 border-gray-300 hover:bg-gray-100'
                    }`}
                  >
                    <span className="text-base">🐂</span>
                    <span>Bovino (Toro)</span>
                  </button>
                </div>
              </div>
            )}

            {/* Propietario row - Buscador integrado igual que en AnimalModal */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Ganadero / Propietario Oficial (Dado de alta en la aplicación) *
              </label>
              <OwnerSearchSelect
                owners={campaignOwners}
                value={propietario}
                campana={campana}
                disabled={!isStallionFormUnlocked}
                isOpen={isOwnerDropdownOpen}
                onOpenChange={setIsOwnerDropdownOpen}
                onSelect={(val) => {
                  setPropietario(val);
                  setIsOwnerDropdownOpen(false);
                  setTimeout(() => {
                    nombreInputRef.current?.focus();
                  }, 10);
                }}
                onTabOut={(shiftKey) => {
                  if (shiftKey) {
                    uelnInputRef.current?.focus();
                  } else {
                    nombreInputRef.current?.focus();
                  }
                }}
              />
              <p className="mt-1 text-[11px] text-gray-500">
                Control de censo: solo se permite escoger ganaderos dados de alta en la aplicación. No se permite entrada manual.
              </p>
            </div>

            {/* Nombre, Fecha Nacimiento, Capa (sin Sexo) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Nombre del {tipo === 'BOVINO' ? 'Toro' : 'Semental'}
                </label>
                <input
                  ref={nombreInputRef}
                  type="text"
                  disabled={!isStallionFormUnlocked}
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value.toUpperCase())}
                  placeholder={tipo === 'BOVINO' ? 'EJ. BRAVÍO HINOJOS (Opcional)' : 'EJ. FARAÓN HI (Opcional)'}
                  className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white font-bold text-gray-900 uppercase placeholder:text-gray-400 placeholder:font-normal placeholder:normal-case focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Fecha Nacimiento (FN)
                </label>
                <input
                  ref={dateInputRef}
                  type="date"
                  disabled={!isStallionFormUnlocked}
                  value={toInputDate(fechaNacimiento)}
                  onChange={(e) => {
                    if (e.target.value) {
                      setFechaNacimiento(fromInputDate(e.target.value));
                    } else {
                      setFechaNacimiento('');
                    }
                  }}
                  onClick={(e) => {
                    try {
                      (e.currentTarget as any).showPicker?.();
                    } catch {}
                  }}
                  className={`w-full text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white font-mono focus:ring-2 focus:ring-emerald-500 cursor-pointer ${
                    !fechaNacimiento ? 'text-gray-400 font-normal' : 'text-gray-900 font-medium'
                  }`}
                  title="Haz clic para abrir el calendario"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Capa / Pelaje *
                </label>
                <select
                  disabled={!isStallionFormUnlocked}
                  value={capa}
                  onChange={(e) => setCapa(e.target.value)}
                  className={`w-full text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-emerald-500 cursor-pointer ${
                    !capa ? 'text-gray-400 font-normal' : 'text-gray-900 font-semibold'
                  }`}
                  required
                >
                  <option value="" className="text-gray-400">-- Seleccionar Capa / Pelaje --</option>
                  {capa && !CAPAS_PELAJES.includes(capa) && (
                    <option value={capa}>{capa} (Actual)</option>
                  )}
                  {CAPAS_PELAJES.map((item, idx) => (
                    <option
                      key={`${item}-${idx}`}
                      value={item === '---------' ? '' : item}
                      disabled={item === '---------'}
                      className={item === '---------' ? 'font-bold text-gray-400 text-center tracking-widest' : ''}
                    >
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Estado Autorización y Campaña fija */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-emerald-50/50 border border-emerald-200 rounded-xl">
              <div>
                <label className="block text-xs font-bold text-emerald-950 mb-1">
                  Estado Autorización *
                </label>
                <select
                  disabled={!isStallionFormUnlocked}
                  value={estadoAprobacion}
                  onChange={(e) => setEstadoAprobacion(e.target.value as any)}
                  className="w-full text-sm px-3 py-2 border border-emerald-300 rounded-lg bg-white font-semibold text-gray-900 focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="AUTORIZADO">🟢 AUTORIZADO</option>
                  <option value="PENDIENTE_VALORACION">🟡 PENDIENTE VALORACIÓN</option>
                  <option value="NO_AUTORIZADO">🔴 NO AUTORIZADO</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-emerald-950 mb-1">
                  Campaña Activa
                </label>
                <input
                  type="text"
                  readOnly
                  disabled
                  value={campana}
                  title="La campaña viene fijada por la campaña activa de la aplicación"
                  className="w-full text-sm px-3 py-2 border border-emerald-200 rounded-lg bg-gray-100 text-gray-600 font-semibold cursor-not-allowed"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Observaciones</label>
              <textarea
                disabled={isReadOnly || !isStallionFormUnlocked}
                rows={2}
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value.toUpperCase())}
                placeholder="Anotaciones de genealogía, comportamiento, etc."
                className="w-full text-xs sm:text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white uppercase placeholder:normal-case placeholder:text-gray-400 focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </fieldset>
            </div>
          )}

          {/* TAB 2: DOCUMENTACIÓN ADJUNTA */}
          {activeTab === 'DOCUMENTOS' && (
            <div className="space-y-4">
              {!isReadOnly && (
                <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-xl">
                  <h3 className="text-sm font-bold text-blue-950 flex items-center gap-1.5 mb-1">
                    <FileText className="w-4 h-4 text-blue-700" />
                    <span>Subir Documentos del Semental</span>
                  </h3>
                  <p className="text-xs text-blue-800">
                    Pasaporte equino DIE, guía sanitaria de traslado, tarjeta de movimiento ganadero, certificado de saneamiento o fotografía del hierro.
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <select
                      value={newDocTipo}
                      onChange={(e) => setNewDocTipo(e.target.value as AnimalDocument['tipo'])}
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
                        onChange={handleFileUpload}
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
              )}

              {/* Document List */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                  Documentos Registrados ({documentos.length})
                </h4>

                {documentos.length === 0 ? (
                  <div className="text-center py-8 bg-gray-50 rounded-xl border border-gray-200 text-gray-500">
                    <p className="text-xs font-medium">No hay documentos adjuntos para este semental</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2">
                    {documentos.map((doc) => (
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
                            <p className="text-xs font-bold text-gray-900 group-hover:text-emerald-800 transition truncate">
                              {doc.nombre}
                            </p>
                            <div className="flex items-center gap-2 text-[11px] text-gray-500 mt-0.5">
                              <span className="font-semibold text-emerald-800 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                                {doc.tipo.replace('_', ' ')}
                              </span>
                              <span>· Subido: {formatDateDDMMYY(doc.fechaSubida)}</span>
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
                            onClick={() => handleDownloadDocument(doc)}
                            className="p-1.5 text-gray-400 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                            title="Descargar documento al ordenador"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          {!isReadOnly && doc.url && onLinkDocumentToOthers && (
                            <button
                              type="button"
                              onClick={() => {
                                if (doc.url) unsavedDocUrlsRef.current.delete(doc.url);
                                onLinkDocumentToOthers(doc, propietario, draftStallionId);
                              }}
                              className="p-1.5 text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 rounded-lg transition cursor-pointer"
                              title="Vincular este mismo archivo a otros animales sin duplicar espacio"
                            >
                              <Link2 className="w-4 h-4" />
                            </button>
                          )}
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={() => handleDeleteDocument(doc.id)}
                              className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                              title="Eliminar documento"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: ANOTACIONES / CUADERNO DE CAMPO */}
          {activeTab === 'ANOTACIONES' && (
            <div className="space-y-4">
              {!isReadOnly && (
                <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl">
                  <h3 className="text-sm font-bold text-emerald-950 flex items-center gap-1.5 mb-1">
                    <MessageSquare className="w-4 h-4 text-emerald-700" />
                    <span>Añadir Anotación / Cuaderno de Campo</span>
                  </h3>
                  <p className="text-xs text-emerald-800">
                    Registra observaciones veterinarias, inspecciones de guardería o incidencias específicas sobre este semental.
                  </p>

                  <div className="mt-3 space-y-2">
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-bold text-gray-700">Categoría:</span>
                      <select
                        value={newNoteCategoria}
                        onChange={(e) => setNewNoteCategoria(e.target.value as Annotation['categoria'])}
                        className="text-xs px-2.5 py-1.5 bg-white border border-emerald-300 rounded-lg font-medium"
                      >
                        <option value="REVISION">Revisión Censo</option>
                        <option value="VETERINARIA">Veterinaria / Saneamiento</option>
                        <option value="GUARDERIA">Inspección Guardería</option>
                        <option value="DOCUMENTAL">Documental / Adjudicación</option>
                        <option value="INCIDENCIA">Incidencia en Campo</option>
                        <option value="OTROS">Otros / Observaciones generales</option>
                      </select>
                    </div>

                    <div className="flex gap-2">
                      <textarea
                        rows={2}
                        value={newNoteText}
                        onChange={(e) => setNewNoteText(e.target.value.toUpperCase())}
                        placeholder="Escribe aquí la anotación (EJ. VALORACIÓN VETERINARIA FAVORABLE EN CAMPAÑA...)"
                        className="w-full text-xs px-3 py-2 border border-gray-300 rounded-lg uppercase placeholder:normal-case focus:ring-2 focus:ring-emerald-500 bg-white"
                      />
                      <button
                        type="button"
                        onClick={handleAddAnnotation}
                        disabled={!newNoteText.trim()}
                        className="px-4 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition flex items-center gap-1 self-stretch shrink-0 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Añadir</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Anotaciones List */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                  Histórico de Anotaciones ({anotaciones.length})
                </h4>

                {anotaciones.length === 0 ? (
                  <div className="text-center py-8 bg-gray-50 rounded-xl border border-gray-200 text-gray-500">
                    <p className="text-xs font-medium">No hay anotaciones registradas aún</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {anotaciones.map((note) => {
                      const isEditingThis = editingNoteId === note.id;

                      if (isEditingThis && !isReadOnly) {
                        return (
                          <div
                            key={note.id}
                            className="p-3 bg-amber-50/80 border-2 border-amber-400 rounded-xl space-y-2 shadow-xs transition"
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-amber-900 flex items-center gap-1">
                                  <Pencil className="w-3.5 h-3.5 text-amber-700" />
                                  Modificar Anotación
                                </span>
                                <span className="text-[11px] text-gray-500">
                                  · {note.fecha} ({note.autor})
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={handleSaveEditAnnotation}
                                  disabled={!editingNoteText.trim()}
                                  className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                                  title="Guardar cambios"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Guardar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={handleCancelEditAnnotation}
                                  className="px-2.5 py-1 bg-gray-200 hover:bg-gray-300 text-gray-700 rounded-lg text-xs font-medium flex items-center gap-1 transition cursor-pointer"
                                  title="Cancelar edición"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  <span>Cancelar</span>
                                </button>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-gray-700">Categoría:</span>
                              <select
                                value={editingNoteCategoria}
                                onChange={(e) => setEditingNoteCategoria(e.target.value as Annotation['categoria'])}
                                className="text-xs px-2.5 py-1 bg-white border border-amber-300 rounded-lg font-medium"
                              >
                                <option value="REVISION">Revisión Censo</option>
                                <option value="VETERINARIA">Veterinaria / Saneamiento</option>
                                <option value="GUARDERIA">Inspección Guardería</option>
                                <option value="DOCUMENTAL">Documental / Adjudicación</option>
                                <option value="INCIDENCIA">Incidencia en Campo</option>
                                <option value="OTROS">Otros / Observaciones generales</option>
                              </select>
                            </div>

                            <textarea
                              rows={2}
                              value={editingNoteText}
                              onChange={(e) => setEditingNoteText(e.target.value.toUpperCase())}
                              placeholder="Modifica el texto de la anotación..."
                              className="w-full text-xs px-3 py-2 border border-amber-300 rounded-lg uppercase placeholder:normal-case focus:ring-2 focus:ring-amber-500 bg-white"
                            />
                          </div>
                        );
                      }

                      return (
                        <div
                          key={note.id}
                          className="p-3 bg-white border border-gray-200 rounded-xl space-y-1.5 hover:border-emerald-300 transition"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-emerald-900 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                {note.categoria}
                              </span>
                              <span className="text-xs font-semibold text-gray-700">{note.autor}</span>
                              <span className="text-[11px] text-gray-400">· {note.fecha}</span>
                            </div>

                            {!isReadOnly && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleStartEditAnnotation(note)}
                                  className="text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 p-1 rounded transition cursor-pointer"
                                  title="Editar anotación"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAnnotation(note.id)}
                                  className="text-gray-400 hover:text-rose-600 hover:bg-rose-50 p-1 rounded transition cursor-pointer"
                                  title="Eliminar anotación"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                          <p className="text-xs text-gray-800 leading-relaxed pl-1 whitespace-pre-wrap">{note.texto}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: HISTORIAL DE ENTRADAS / SALIDAS DEL SEMENTAL */}
          {activeTab === 'MOVIMIENTOS' && isEditing && stallion && (
            <div className="space-y-4">
              {!isReadOnly && onRegisterMovement && (
                <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-amber-950">
                      Control de Presencia en Marisma ({stallion.plazaNumero || 'SEMENTAL'})
                    </p>
                    <p className="text-[11px] text-amber-800">
                      Registra entradas o salidas sin afectar al cómputo ordinario de plazas.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRegisterMovement(stallion)}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer shrink-0"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>Registrar Entrada / Salida</span>
                  </button>
                </div>
              )}

              {stallionMovements.length === 0 ? (
                <div className="text-center py-10 text-gray-500 text-xs bg-gray-50 border border-dashed border-gray-300 rounded-xl">
                  Este semental no tiene movimientos registrados todavía.
                </div>
              ) : (
                <div className="space-y-3">
                  {stallionMovements.map((mov, index) => {
                    const isLatest = index === 0;
                    const isEditingThis = editingMovementId === mov.id && editMovDraft;
                    const isEntrada = mov.tipoMovimiento === 'ENTRADA';

                    return (
                      <div
                        key={mov.id}
                        className={`p-4 rounded-xl border transition ${
                          isLatest
                            ? 'bg-white border-emerald-300 shadow-xs'
                            : 'bg-gray-50/80 border-gray-200 opacity-90'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-gray-100">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                isEntrada
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : 'bg-rose-100 text-rose-800 border border-rose-300'
                              }`}
                            >
                              {isEntrada ? (
                                <ArrowDownLeft className="w-3.5 h-3.5" />
                              ) : (
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              )}
                              <span>{mov.tipoMovimiento}</span>
                            </span>
                            <span className="text-xs font-bold text-gray-900">
                              {formatDateDDMMYY(mov.fecha)}
                            </span>
                            {mov.campana && (
                              <span className="text-[11px] font-semibold bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200">
                                Campaña {mov.campana}
                              </span>
                            )}
                            {isLatest ? (
                              <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-600 text-white px-2 py-0.5 rounded-full">
                                Último movimiento
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 text-[11px] text-gray-500 bg-gray-100 px-2 py-0.5 rounded border border-gray-200"
                                title="Solo se puede editar o eliminar el último movimiento para evitar inconsistencias"
                              >
                                <Lock className="w-3 h-3 text-gray-400" />
                                <span>Bloqueado</span>
                              </span>
                            )}
                          </div>

                          {isLatest && !isReadOnly && !isEditingThis && (
                            <div className="flex items-center gap-1.5">
                              {onUpdateMovement && (
                                <button
                                  type="button"
                                  disabled={isProcessingMovement}
                                  onClick={() => handleStartEditLatestMovement(mov)}
                                  className="px-2.5 py-1 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  title="Editar último movimiento"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>Editar</span>
                                </button>
                              )}
                              {onDeleteMovement && (
                                <button
                                  type="button"
                                  disabled={isProcessingMovement}
                                  onClick={() => handleDeleteLatestMovement(mov)}
                                  className="px-2.5 py-1 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded-lg transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  title="Eliminar último movimiento y revertir estado"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Eliminar</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {isEditingThis && editMovDraft ? (
                          <div className="mt-3 space-y-3 bg-emerald-50/50 p-3.5 rounded-xl border border-emerald-200">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                              <div>
                                <label className="block font-bold text-gray-700 mb-1">Tipo</label>
                                <select
                                  value={editMovDraft.tipoMovimiento}
                                  onChange={(e) =>
                                    setEditMovDraft({
                                      ...editMovDraft,
                                      tipoMovimiento: e.target.value as 'ENTRADA' | 'SALIDA',
                                      liberarPlaza: false,
                                    })
                                  }
                                  className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg font-medium"
                                >
                                  <option value="ENTRADA">ENTRADA</option>
                                  <option value="SALIDA">SALIDA</option>
                                </select>
                              </div>

                              <div>
                                <label className="block font-bold text-gray-700 mb-1">Fecha</label>
                                <input
                                  type="date"
                                  value={toInputDate(editMovDraft.fecha)}
                                  onChange={(e) =>
                                    setEditMovDraft({
                                      ...editMovDraft,
                                      fecha: fromInputDate(e.target.value) || e.target.value,
                                    })
                                  }
                                  className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg font-medium"
                                />
                              </div>

                              <div>
                                <label className="block font-bold text-gray-700 mb-1">Motivo</label>
                                <select
                                  value={editMovDraft.motivo}
                                  onChange={(e) =>
                                    setEditMovDraft({
                                      ...editMovDraft,
                                      motivo: e.target.value as Movement['motivo'],
                                    })
                                  }
                                  className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg font-medium"
                                >
                                  <option value="ADJUDICACION">Adjudicación</option>
                                  <option value="SANEAMIENTO">Saneamiento</option>
                                  <option value="VENTA">Venta</option>
                                  <option value="PARIDERA">Paridera</option>
                                  <option value="RETIRADA_TEMPORAL">Retirada Temporal</option>
                                  <option value="TRASLADO_CUADRA">Traslado a Cuadra</option>
                                  <option value="FALLECIMIENTO">Fallecimiento</option>
                                  <option value="OTRO">Otro</option>
                                </select>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                              <div>
                                <label className="block font-bold text-gray-700 mb-1">Nº Guía Sanitaria</label>
                                <input
                                  type="text"
                                  value={editMovDraft.numeroGuia || ''}
                                  onChange={(e) =>
                                    setEditMovDraft({ ...editMovDraft, numeroGuia: e.target.value.toUpperCase() })
                                  }
                                  className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg uppercase"
                                  placeholder="Opcional"
                                />
                              </div>
                              <div>
                                <label className="block font-bold text-gray-700 mb-1">Guarda Responsable</label>
                                <input
                                  type="text"
                                  value={editMovDraft.guardaResponsable || ''}
                                  onChange={(e) =>
                                    setEditMovDraft({
                                      ...editMovDraft,
                                      guardaResponsable: e.target.value.toUpperCase(),
                                    })
                                  }
                                  className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg uppercase"
                                />
                              </div>
                            </div>

                            <div className="text-xs">
                              <label className="block font-bold text-gray-700 mb-1">Observaciones</label>
                              <textarea
                                rows={2}
                                value={editMovDraft.observaciones || ''}
                                onChange={(e) =>
                                  setEditMovDraft({
                                    ...editMovDraft,
                                    observaciones: e.target.value.toUpperCase(),
                                  })
                                }
                                className="w-full px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg uppercase"
                              />
                            </div>

                            <div className="flex justify-end gap-2 pt-1">
                              <button
                                type="button"
                                disabled={isProcessingMovement}
                                onClick={handleCancelEditLatestMovement}
                                className="px-3 py-1.5 bg-white border border-gray-300 text-gray-700 hover:bg-gray-100 rounded-lg text-xs font-bold transition cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={isProcessingMovement}
                                onClick={handleSaveEditLatestMovement}
                                className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold transition inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>{isProcessingMovement ? 'Guardando...' : 'Guardar Movimiento'}</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-gray-700">
                            <div>
                              <span className="font-semibold text-gray-500">Motivo:</span>{' '}
                              <span className="font-bold text-gray-900">{mov.motivo}</span>
                            </div>
                            <div>
                              <span className="font-semibold text-gray-500">Titular en fecha:</span>{' '}
                              <span className="font-medium text-gray-900">{mov.propietario || '-'}</span>
                            </div>
                            <div>
                              <span className="font-semibold text-gray-500">Código Semental:</span>{' '}
                              <span className="font-mono font-bold text-amber-900 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                {mov.plazaNumero || stallion.plazaNumero || 'SEMENTAL'}
                              </span>
                            </div>
                            <div>
                              <span className="font-semibold text-gray-500">Guía / Guarda:</span>{' '}
                              <span>{mov.numeroGuia || 'Sin guía'}</span> ·{' '}
                              <span>{mov.guardaResponsable || '-'}</span>
                            </div>
                            {mov.observaciones && (
                              <div className="sm:col-span-2 bg-gray-50 p-2 rounded-lg border border-gray-100 text-gray-700 mt-1">
                                <span className="font-semibold text-gray-500">Observaciones:</span>{' '}
                                {mov.observaciones}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="pt-4 border-t border-gray-200 flex items-center justify-between">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition cursor-pointer"
            >
              {isReadOnly ? 'Cerrar' : 'Cancelar'}
            </button>
            {!isReadOnly && (
              <button
                type="submit"
                disabled={!isStallionFormUnlocked || isChipEqualToUeln}
                className={`flex items-center gap-2 px-5 py-2.5 text-white text-xs sm:text-sm font-bold rounded-lg shadow-xs transition active:scale-95 ${
                  !isStallionFormUnlocked || isChipEqualToUeln
                    ? 'bg-gray-300 text-gray-500 cursor-not-allowed opacity-60'
                    : 'bg-[#008744] hover:bg-[#00743a] cursor-pointer'
                }`}
              >
                <Save className="w-4 h-4" />
                <span>{isEditing ? 'Guardar Cambios' : 'Guardar Semental'}</span>
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Visor Oficial de Documentos */}
      <DocumentViewerModal
        isOpen={!!viewingDoc}
        onClose={() => setViewingDoc(null)}
        document={viewingDoc}
      />
    </div>
  );
};
