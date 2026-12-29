import React, { useState, useMemo, useRef, useEffect, useDeferredValue } from 'react';
import {
  Stallion,
  Owner,
  AnimalType,
  Animal,
  AnimalDocument,
  Movement,
  User,
  CampaignSaneamientoDates,
} from '../types/marisma';
import {
  Award,
  Plus,
  Search,
  Edit2,
  Trash2,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Eye,
  ArrowLeftRight,
  FileText,
  MessageSquare,
  X,
} from 'lucide-react';
import { formatDateDDMMYY } from '../utils/dateUtils';
import { dialogService } from '../services/dialogService';
import { StallionModal } from './stallions/StallionModal';
import { PaginationControls } from './PaginationControls';
import {
  SaneamientoModeBar,
  SaneamientoCell,
  SaneamientoColumnHeader,
  SaneamientoFilterValue,
  matchesSaneamientoFilter,
} from './SaneamientoModeBar';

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
  saneamientoDates?: CampaignSaneamientoDates;
  onUpdateCampaignSaneamientos?: (campana: string, dates: CampaignSaneamientoDates) => Promise<boolean | void>;
  onToggleStallionSaneamiento?: (stallionId: string, patch: { saneamiento1?: boolean; saneamiento2?: boolean }) => void;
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
  saneamientoDates,
  onUpdateCampaignSaneamientos,
  onToggleStallionSaneamiento,
}) => {
  const isReadOnly = currentUser?.rol !== 'ADMINISTRADOR';
  const ITEMS_PER_PAGE = 9;
  const [selectedType, setSelectedType] = useState<'TODOS' | AnimalType>(initialType);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [currentPage, setCurrentPage] = useState(1);
  const [showAll, setShowAll] = useState(false);
  const [sortField, setSortField] = useState<'plazaNumero' | 'propietario'>('plazaNumero');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [isSaneamientoMode, setIsSaneamientoMode] = useState(false);
  const [filterSaneamiento, setFilterSaneamiento] = useState<SaneamientoFilterValue>('');

  // Solo permitir Modo Saneamiento y su filtro en la pestaña BOVINO
  useEffect(() => {
    if (selectedType !== 'BOVINO') {
      setIsSaneamientoMode(false);
      setFilterSaneamiento('');
    }
  }, [selectedType]);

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

  const saneamientoCounts = useMemo(() => {
    const bovinos = speciesStallions.filter((s) => s.tipo === 'BOVINO');
    return {
      total: bovinos.length,
      s1: bovinos.filter((s) => Boolean(s.saneamiento1)).length,
      s2: bovinos.filter((s) => Boolean(s.saneamiento2)).length,
    };
  }, [speciesStallions]);

  // Filtered by species tab first, then search query, ordered alphabetically by owner name
  const filteredStallions = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const list = speciesStallions.filter((s) => {
      if (
        selectedType === 'BOVINO' &&
        !matchesSaneamientoFilter(filterSaneamiento, s.saneamiento1, s.saneamiento2, false)
      ) {
        return false;
      }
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
  }, [speciesStallions, deferredSearch, sortField, sortDirection, selectedType, filterSaneamiento]);

  // Reiniciar a la página 1 al cambiar especie, campaña, búsqueda, orden o modo Ver todo
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedType, activeCampaign, deferredSearch, filterSaneamiento, sortField, sortDirection, showAll]);

  const totalPages = Math.max(1, Math.ceil(filteredStallions.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedStallions = useMemo(() => {
    if (showAll) return filteredStallions;
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredStallions.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredStallions, showAll, safePage]);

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

        {selectedType === 'BOVINO' && isSaneamientoMode && !isReadOnly && (
          <SaneamientoModeBar
            campana={activeCampaign}
            dates={saneamientoDates}
            s1Count={saneamientoCounts.s1}
            s2Count={saneamientoCounts.s2}
            totalEligible={saneamientoCounts.total}
            entityLabel="sementales bovinos"
            filterValue={filterSaneamiento}
            onFilterChange={setFilterSaneamiento}
            onSaveDates={onUpdateCampaignSaneamientos}
          />
        )}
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
                {selectedType === 'BOVINO' && (
                  <th
                    className={`py-2.5 px-2 text-center whitespace-nowrap w-[1%] transition-colors ${
                      isSaneamientoMode && !isReadOnly ? 'bg-teal-900 text-teal-100' : ''
                    }`}
                  >
                    <SaneamientoColumnHeader
                      dates={saneamientoDates}
                      isActive={isSaneamientoMode}
                      isReadOnly={isReadOnly}
                      onToggle={() => setIsSaneamientoMode((prev) => !prev)}
                    />
                  </th>
                )}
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
                    colSpan={selectedType === 'BOVINO' ? 10 : 9}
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
                paginatedStallions.map((st, idx) => {
                  const prevStallion = idx > 0 ? paginatedStallions[idx - 1] : null;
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

                      {/* Saneamiento (solo Sementales Bovinos) */}
                      {selectedType === 'BOVINO' && (
                        <td
                          className={`py-2.5 px-2 text-center whitespace-nowrap ${
                            isSaneamientoMode && !isReadOnly ? 'bg-teal-50/40' : ''
                          }`}
                        >
                          <SaneamientoCell
                            s1={Boolean(st.saneamiento1)}
                            s2={Boolean(st.saneamiento2)}
                            dates={saneamientoDates}
                            editable={isSaneamientoMode && !isReadOnly}
                            onToggle={
                              onToggleStallionSaneamiento
                                ? (patch) => onToggleStallionSaneamiento(st.id, patch)
                                : undefined
                            }
                          />
                        </td>
                      )}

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

        {/* Paginación de 9 en 9 + botón Ver todo */}
        {filteredStallions.length > ITEMS_PER_PAGE && (
          <div className="px-4 py-3 bg-white border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <span className="text-gray-500 font-medium">
              {showAll ? (
                <>
                  Mostrando todos los <span className="font-bold text-gray-800">{filteredStallions.length}</span> sementales
                </>
              ) : (
                <>
                  Mostrando{' '}
                  <span className="font-bold text-gray-800">{(safePage - 1) * ITEMS_PER_PAGE + 1}</span> a{' '}
                  <span className="font-bold text-gray-800">
                    {Math.min(safePage * ITEMS_PER_PAGE, filteredStallions.length)}
                  </span>{' '}
                  de <span className="font-bold text-gray-800">{filteredStallions.length}</span> sementales
                </>
              )}
            </span>

            <PaginationControls
              currentPage={safePage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              showAll={showAll}
              onToggleShowAll={() => setShowAll((prev) => !prev)}
              showAllLabel="Ver todo"
              paginateLabel={`Paginar (${ITEMS_PER_PAGE})`}
            />
          </div>
        )}

        {/* Table footer info (Igual que en AnimalTable) */}
        <div className="bg-gray-50 px-4 py-3 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between text-xs text-gray-500 gap-2">
          <div>
            Total filtrado: <strong>{filteredStallions.length}</strong> de <strong>{speciesStallions.length}</strong> sementales en la campaña <strong>{activeCampaign}</strong>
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
          saneamientoDates={saneamientoDates}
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
