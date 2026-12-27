import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Owner, Animal, Association, User } from '../types/marisma';
import { dialogService } from '../services/dialogService';
import {
  Users,
  Search,
  Plus,
  Phone,
  Mail,
  MapPin,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Eye,
  Edit2,
  Trash2,
  Building2,
  FileSpreadsheet,
  AlertTriangle,
  Info,
  Check,
  X,
} from 'lucide-react';
import { DeleteOwnerModal } from './owners/DeleteOwnerModal';
import { OwnerModal } from './owners/OwnerModal';
import { AssociationsModal } from './owners/AssociationsModal';

interface OwnersViewProps {
  owners: Owner[];
  associations: Association[];
  animals: Animal[];
  activeCampaign: string;
  currentUser?: User;
  onSaveOwner: (owner: Owner) => Promise<void> | void;
  onDeleteOwner: (ownerId: string, reassignAnimalesTo?: string) => Promise<void> | void;
  onSaveAssociation: (association: Association, isUpdate?: boolean) => Promise<void>;
  onDeleteAssociation: (associationId: string, reassignTo?: string) => Promise<void>;
  onViewAnimal: (animal: Animal) => void;
}

export const OwnersView: React.FC<OwnersViewProps> = ({
  owners,
  associations,
  animals,
  activeCampaign,
  currentUser,
  onSaveOwner,
  onDeleteOwner,
  onSaveAssociation,
  onDeleteAssociation,
  onViewAnimal,
}) => {
  const isReadOnly = currentUser?.rol !== 'ADMINISTRADOR';
  const [search, setSearch] = useState('');
  const [selectedOwnerForModal, setSelectedOwnerForModal] = useState<Owner | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAssociationModalOpen, setIsAssociationModalOpen] = useState(false);
  const [expandedOwnerId, setExpandedOwnerId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [ownerToDelete, setOwnerToDelete] = useState<Owner | null>(null);
  const [targetOwnerForAnimals, setTargetOwnerForAnimals] = useState<string>('');
  const [isDeleting, setIsDeleting] = useState(false);
  const isDeletingRef = useRef(false);

  // Ordenación y filtros
  const [selectedAsociacionFilter, setSelectedAsociacionFilter] = useState<string>('TODAS');
  const [sortField, setSortField] = useState<'nombre' | 'dni' | 'animales' | 'asociacion'>('nombre');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  useEffect(() => {
    if (
      selectedAsociacionFilter !== 'TODAS' &&
      !associations.some((a) => a.nombre === selectedAsociacionFilter)
    ) {
      setSelectedAsociacionFilter('TODAS');
    }
  }, [associations, selectedAsociacionFilter]);

  const handleSort = (field: 'nombre' | 'dni' | 'animales' | 'asociacion') => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  // Obtener animales asignados a un propietario en la campaña activa (solo titulares, sin duplicar por rastra ajena)
  const getOwnerAnimals = (owner: Owner) => {
    return animals.filter(
      (a) =>
        a.propietario.trim().toLowerCase() === owner.nombreCompleto.trim().toLowerCase() &&
        a.campana === activeCampaign
    );
  };

  // Filtered owners: pertenecen a la campaña activa (o sin campaña asignada para compatibilidad)
  const campaignOwners = useMemo(() => {
    return owners.filter((o) => !o.campana || o.campana === activeCampaign);
  }, [owners, activeCampaign]);

  // Total de animales censados pertenecientes a ganaderos de la campaña
  const totalCampañaAnimalsCount = useMemo(() => {
    return campaignOwners.reduce((acc, o) => acc + getOwnerAnimals(o).length, 0);
  }, [campaignOwners, animals, activeCampaign]);

  // Filtered and sorted owners
  const filteredOwners = useMemo(() => {
    let list = campaignOwners;

    if (selectedAsociacionFilter !== 'TODAS') {
      list = list.filter((o) => (o.asociacion || '') === selectedAsociacionFilter);
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (o) =>
          o.nombreCompleto.toLowerCase().includes(q) ||
          o.dniCif.toLowerCase().includes(q) ||
          o.telefono.includes(q) ||
          (o.asociacion && o.asociacion.toLowerCase().includes(q)) ||
          (o.codigoRega && o.codigoRega.toLowerCase().includes(q)) ||
          (o.municipio && o.municipio.toLowerCase().includes(q))
      );
    }

    return [...list].sort((a, b) => {
      if (sortField === 'nombre') {
        const comp = a.nombreCompleto.trim().localeCompare(b.nombreCompleto.trim(), 'es', { sensitivity: 'base' });
        return sortDirection === 'asc' ? comp : -comp;
      }
      if (sortField === 'dni') {
        const comp = (a.dniCif || '').trim().localeCompare((b.dniCif || '').trim(), 'es', { sensitivity: 'base' });
        return sortDirection === 'asc' ? comp : -comp;
      }
      if (sortField === 'asociacion') {
        const comp = (a.asociacion || '').trim().localeCompare((b.asociacion || '').trim(), 'es', { sensitivity: 'base' });
        return sortDirection === 'asc' ? comp : -comp;
      }
      if (sortField === 'animales') {
        const countA = getOwnerAnimals(a).length;
        const countB = getOwnerAnimals(b).length;
        return sortDirection === 'asc' ? countA - countB : countB - countA;
      }
      return 0;
    });
  }, [campaignOwners, search, selectedAsociacionFilter, sortField, sortDirection, animals, activeCampaign]);

  // Paginación (8 propietarios por página)
  const ITEMS_PER_PAGE = 8;
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [showAll, setShowAll] = useState<boolean>(false);
  const totalPages = Math.ceil(filteredOwners.length / ITEMS_PER_PAGE) || 1;
  const paginatedOwners = useMemo(() => {
    if (showAll) return filteredOwners;
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredOwners.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredOwners, currentPage, showAll]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, selectedAsociacionFilter, activeCampaign]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const handleOpenAdd = () => {
    setSelectedOwnerForModal(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (owner: Owner) => {
    setSelectedOwnerForModal(owner);
    setIsModalOpen(true);
  };

  const handleInitiateDeleteOwner = (owner: Owner) => {
    setFeedback(null);
    const otherOwners = campaignOwners.filter((o) => o.id !== owner.id);
    setTargetOwnerForAnimals(otherOwners.length > 0 ? otherOwners[0].nombreCompleto : '');
    setOwnerToDelete(owner);
  };

  const executeDeleteOwner = async (ownerId: string, reassignAnimalesTo?: string) => {
    if (isDeletingRef.current) return;
    isDeletingRef.current = true;
    setIsDeleting(true);
    try {
      await onDeleteOwner(ownerId, reassignAnimalesTo);
      setOwnerToDelete(null);
      setFeedback({
        type: 'success',
        message: reassignAnimalesTo
          ? `Ganadero eliminado y sus animales reasignados exitosamente a "${reassignAnimalesTo}".`
          : 'Ganadero eliminado correctamente del censo.',
      });
      setTimeout(() => setFeedback(null), 5000);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err.message || 'Error al eliminar el ganadero.',
      });
    } finally {
      isDeletingRef.current = false;
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Feedback Banner Global */}
      {feedback && (
        <div
          className={`p-4 rounded-xl border flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold animate-in fade-in ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : 'bg-rose-50 border-rose-300 text-rose-950'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.type === 'success' ? (
              <Check className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            onClick={() => setFeedback(null)}
            className="text-gray-400 hover:text-gray-700 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header Card */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3 shrink-0">
            <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight whitespace-nowrap">
              CENSO DE PROPIETARIOS
            </h1>
            <span className="bg-emerald-100 text-emerald-800 text-xs font-bold px-2.5 py-0.5 rounded-full border border-emerald-300 whitespace-nowrap">
              {campaignOwners.length} Titulares ({activeCampaign})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Search - justo antes de asociaciones */}
            <div className="relative w-56 sm:w-64 lg:w-72">
              <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-gray-400">
                <Search className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              <input
                type="text"
                aria-label="Buscar propietarios por nombre, DNI o REGA"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por Nombre, DNI, REGA…"
                className="w-full pl-8 pr-7 py-2 border border-gray-300 rounded-lg text-xs sm:text-sm bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 transition-colors"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Limpiar búsqueda de propietarios"
                  className="absolute inset-y-0 right-0 pr-2 flex items-center text-gray-400 hover:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              onClick={() => setIsAssociationModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs sm:text-sm font-bold rounded-lg shadow-xs transition whitespace-nowrap"
              title="Gestionar asociaciones de propietarios y comunitarias"
            >
              <Building2 className="w-4 h-4 text-emerald-700" />
              <span>ASOCIACIONES ({associations.length})</span>
            </button>

            {!isReadOnly && (
              <button
                onClick={handleOpenAdd}
                className="flex items-center gap-1.5 px-4 py-2 bg-[#008744] hover:bg-[#00743a] text-white text-xs sm:text-sm font-bold rounded-lg shadow-sm transition whitespace-nowrap"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>NUEVO PROPIETARIO</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Filtros secundarios y métricas */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-gray-50 border border-gray-200 rounded-xl p-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider px-1">
            Asociación:
          </span>
          <button
            type="button"
            onClick={() => setSelectedAsociacionFilter('TODAS')}
            className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
              selectedAsociacionFilter === 'TODAS'
                ? 'bg-gray-900 text-white shadow-xs'
                : 'bg-white text-gray-600 hover:bg-gray-100 border border-gray-200'
            }`}
          >
            Todas ({campaignOwners.length})
          </button>
          {associations.map((assoc) => {
            const count = campaignOwners.filter((o) => o.asociacion === assoc.nombre).length;
            return (
              <button
                key={assoc.id}
                type="button"
                onClick={() => setSelectedAsociacionFilter(assoc.nombre)}
                className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer flex items-center gap-1 ${
                  selectedAsociacionFilter === assoc.nombre
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'bg-white text-blue-900 hover:bg-blue-50 border border-blue-200'
                }`}
              >
                <span>{assoc.nombre}</span>
                <span className="text-[10px] opacity-80">({count})</span>
              </button>
            );
          })}
        </div>

        <div className="text-[11px] font-semibold text-emerald-900 bg-emerald-100/70 border border-emerald-300 rounded-lg px-2.5 py-1">
          Total ganado en campaña {activeCampaign}: <span className="font-bold">{totalCampañaAnimalsCount} animales</span>
        </div>
      </div>

      {/* Main Owners Table Card */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-[#111827] text-white border-b border-gray-800 text-[11px] font-bold tracking-wider uppercase leading-tight select-none">
                {/* 1. Nombre y Apellidos (Sortable) */}
                <th
                  aria-sort={sortField === 'nombre' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="py-1 px-2 min-w-[240px]"
                >
                  <button
                    type="button"
                    onClick={() => handleSort('nombre')}
                    className="w-full text-left py-1.5 px-2 rounded hover:bg-gray-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                    title="Ordenar por Nombre y Apellidos"
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <span>NOMBRE Y APELLIDOS</span>
                      {sortField === 'nombre' ? (
                        sortDirection === 'asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <ArrowDown className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-gray-400 shrink-0 opacity-70" aria-hidden="true" />
                      )}
                    </div>
                  </button>
                </th>

                {/* 2. Asociación (Sortable) */}
                <th
                  aria-sort={sortField === 'asociacion' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="py-1 px-2 whitespace-nowrap min-w-[140px]"
                >
                  <button
                    type="button"
                    onClick={() => handleSort('asociacion')}
                    className="w-full text-left py-1.5 px-2 rounded hover:bg-gray-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                    title="Ordenar por Asociación"
                  >
                    <div className="inline-flex items-center gap-1.5">
                      <span>ASOCIACIÓN</span>
                      {sortField === 'asociacion' ? (
                        sortDirection === 'asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <ArrowDown className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-gray-400 shrink-0 opacity-70" aria-hidden="true" />
                      )}
                    </div>
                  </button>
                </th>

                {/* 3. Ganado Asignado (Sortable) */}
                <th
                  aria-sort={sortField === 'animales' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="py-1 px-2 text-center whitespace-nowrap min-w-[140px]"
                >
                  <button
                    type="button"
                    onClick={() => handleSort('animales')}
                    className="w-full py-1.5 px-2 rounded hover:bg-gray-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                    title="Ordenar por cantidad de animales asignados"
                  >
                    <div className="inline-flex items-center gap-1.5 justify-center">
                      <span>GANADO ({activeCampaign})</span>
                      {sortField === 'animales' ? (
                        sortDirection === 'asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <ArrowDown className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-gray-400 shrink-0 opacity-70" aria-hidden="true" />
                      )}
                    </div>
                  </button>
                </th>

                {/* 4. Acciones */}
                {!isReadOnly && (
                  <th className="py-2.5 px-3 text-center whitespace-nowrap w-[110px]">
                    <span>GESTIÓN</span>
                  </th>
                )}
              </tr>
            </thead>

            <tbody className="divide-y divide-gray-200 bg-white">
              {filteredOwners.length === 0 ? (
                <tr>
                  <td colSpan={isReadOnly ? 3 : 4} className="py-12 text-center text-gray-500">
                    <Users className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                    <p className="text-base font-semibold text-gray-700">No se encontraron propietarios</p>
                    <p className="text-xs text-gray-500 mt-1">
                      Pruebe a cambiar el término de búsqueda o el filtro de asociación.
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedOwners.map((owner) => {
                  const currentCampaignAnimals = getOwnerAnimals(owner);
                  const equinoAnimals = currentCampaignAnimals.filter((a) => a.tipo === 'EQUINO');
                  const bovinoAnimals = currentCampaignAnimals.filter((a) => a.tipo === 'BOVINO');
                  const isExpanded = expandedOwnerId === owner.id;

                  const renderAnimalCard = (ani: Animal) => {
                    const isBovino = ani.tipo === 'BOVINO';
                    const primaryLabel = isBovino
                      ? ani.identificacion1 || 'Sin Crotal'
                      : ani.nombreAnimal || 'Sin Nombre';
                    const subtitle = isBovino
                      ? `BOVINO · ${ani.capa || 'Capa no def.'}`
                      : `EQUINO · ${ani.capa || 'Capa no def.'} · ${ani.identificacion1 || 'Sin Chip'}`;

                    return (
                      <div
                        key={ani.id}
                        className={`p-2.5 rounded-lg border transition flex items-center justify-between text-xs ${
                          isBovino
                            ? 'border-amber-200 bg-amber-50/30 hover:bg-amber-50/70 hover:border-amber-400'
                            : 'border-emerald-200/80 bg-emerald-50/20 hover:bg-emerald-50/60 hover:border-emerald-400'
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-mono font-black px-1.5 py-0.5 rounded text-[11px] shrink-0 ${
                                isBovino
                                  ? 'text-amber-950 bg-amber-100'
                                  : 'text-emerald-900 bg-emerald-100'
                              }`}
                            >
                              {ani.plazaNumero}
                            </span>
                            <span
                              className={`font-bold truncate ${
                                isBovino
                                  ? ani.identificacion1
                                    ? 'font-mono text-gray-900'
                                    : 'italic text-gray-500'
                                  : 'text-gray-900'
                              }`}
                            >
                              {primaryLabel}
                            </span>
                          </div>
                          <div className="text-[10px] text-gray-500 mt-1 truncate">
                            {subtitle}
                          </div>
                          {ani.rastra && (
                            <span className="inline-block mt-1 bg-amber-100 text-amber-900 text-[10px] font-bold px-1.5 py-0.2 rounded border border-amber-300">
                              🍼 Rastra: {ani.rastra.nombre || ani.rastra.rastrasChip}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onViewAnimal(ani)}
                          className={`px-2.5 py-1.5 bg-white border rounded-lg text-xs font-bold transition flex items-center gap-1 shrink-0 cursor-pointer shadow-2xs ${
                            isBovino
                              ? 'hover:bg-amber-600 hover:text-white text-amber-800 border-amber-300'
                              : 'hover:bg-emerald-700 hover:text-white text-emerald-700 border-emerald-300'
                          }`}
                          title="Ver ficha completa del animal"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Ficha</span>
                        </button>
                      </div>
                    );
                  };

                  return (
                    <React.Fragment key={owner.id}>
                      <tr
                        className={`hover:bg-gray-50 transition border-b border-gray-100 ${
                          isExpanded ? 'bg-emerald-50/20' : ''
                        }`}
                      >
                        {/* 1. Nombre y Apellidos */}
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setExpandedOwnerId(isExpanded ? null : owner.id)}
                              aria-expanded={isExpanded}
                              aria-label={isExpanded ? `Ocultar ganado de ${owner.nombreCompleto}` : `Ver ganado de ${owner.nombreCompleto}`}
                              className={`p-1 rounded hover:bg-gray-200 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                                isExpanded ? 'text-emerald-700 bg-emerald-100' : 'text-gray-400'
                              }`}
                              title={isExpanded ? 'Ocultar ganado' : 'Ver ganado'}
                            >
                              <ChevronRight
                                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                                  isExpanded ? 'rotate-90' : ''
                                }`}
                                aria-hidden="true"
                              />
                            </button>
                            <div className="min-w-0">
                              <span className="font-bold text-gray-900 block leading-tight truncate">
                                {owner.nombreCompleto}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* 2. Asociación */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          {owner.asociacion ? (
                            <span className="text-[11px] bg-blue-50 text-blue-800 px-2 py-0.5 rounded border border-blue-200 font-semibold inline-flex items-center gap-1">
                              <Building2 className="w-3 h-3 text-blue-700 shrink-0" aria-hidden="true" />
                              <span>{owner.asociacion}</span>
                            </span>
                          ) : (
                            <span className="text-gray-300">-</span>
                          )}
                        </td>

                        {/* 3. Ganado Asignado */}
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          <div className="inline-flex flex-col items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setExpandedOwnerId(isExpanded ? null : owner.id)}
                              aria-expanded={isExpanded}
                              aria-label={isExpanded ? `Ocultar ${currentCampaignAnimals.length} animales de ${owner.nombreCompleto}` : `Ver ${currentCampaignAnimals.length} animales de ${owner.nombreCompleto}`}
                              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                                currentCampaignAnimals.length > 0
                                  ? 'bg-emerald-100 text-emerald-900 border border-emerald-300 hover:bg-emerald-200 shadow-2xs'
                                  : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                              }`}
                              title="Haz clic para ver/ocultar los animales asignados a este titular"
                            >
                              <span>{currentCampaignAnimals.length}</span>
                              <span className="text-[10px] font-normal uppercase">
                                {currentCampaignAnimals.length === 1 ? 'animal' : 'animales'}
                              </span>
                              <ChevronDown
                                className={`w-3 h-3 transition-transform duration-200 ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                                aria-hidden="true"
                              />
                            </button>
                            {currentCampaignAnimals.length > 0 && (
                              <div className="flex items-center justify-center gap-1 text-[10px] font-semibold">
                                {equinoAnimals.length > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                                    {equinoAnimals.length} {equinoAnimals.length === 1 ? 'Equino' : 'Equinos'}
                                  </span>
                                )}
                                {bovinoAnimals.length > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200">
                                    {bovinoAnimals.length} {bovinoAnimals.length === 1 ? 'Bovino' : 'Bovinos'}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </td>

                        {/* 4. Acciones */}
                        {!isReadOnly && (
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(owner)}
                                aria-label={`Editar propietario ${owner.nombreCompleto}`}
                                className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                title="Editar datos del propietario"
                              >
                                <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleInitiateDeleteOwner(owner)}
                                aria-label={`Eliminar propietario ${owner.nombreCompleto}`}
                                className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                                title="Eliminar propietario"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>

                      {/* Sub-fila expandible con el listado de animales */}
                      {isExpanded && (
                        <tr className="bg-slate-50 border-b-2 border-emerald-300">
                          <td colSpan={isReadOnly ? 3 : 4} className="p-3 sm:p-4">
                            <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-xs">
                              <div className="pb-2.5 mb-2.5 border-b border-gray-100">
                                <div className="flex items-center justify-between">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-xs font-bold text-gray-800">
                                        Animales censados de {owner.nombreCompleto} ({activeCampaign})
                                      </span>
                                      <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                        Total: {currentCampaignAnimals.length}
                                      </span>
                                      {equinoAnimals.length > 0 && (
                                        <span className="text-[11px] font-semibold text-emerald-900 bg-emerald-100/70 px-2 py-0.5 rounded border border-emerald-200">
                                          🐎 {equinoAnimals.length} {equinoAnimals.length === 1 ? 'Equino' : 'Equinos'}
                                        </span>
                                      )}
                                      {bovinoAnimals.length > 0 && (
                                        <span className="text-[11px] font-semibold text-amber-950 bg-amber-100/80 px-2 py-0.5 rounded border border-amber-300">
                                          🐂 {bovinoAnimals.length} {bovinoAnimals.length === 1 ? 'Bovino' : 'Bovinos'}
                                        </span>
                                      )}
                                    </div>
                                  <button
                                    type="button"
                                    onClick={() => setExpandedOwnerId(null)}
                                    className="text-xs text-gray-400 hover:text-gray-600 cursor-pointer"
                                  >
                                    ✕ Cerrar
                                  </button>
                                </div>

                                {/* Ficha rápida de contacto del titular al expandir */}
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 mt-1.5">
                                  {owner.dniCif && (
                                    <span className="font-mono bg-gray-100 text-gray-800 px-1.5 py-0.2 rounded text-[11px]">
                                      <strong>DNI/CIF:</strong> {owner.dniCif}
                                    </span>
                                  )}
                                  {owner.codigoRega && (
                                    <span className="font-mono bg-emerald-50 text-emerald-800 border border-emerald-200 px-1.5 py-0.2 rounded text-[11px]">
                                      <strong>REGA:</strong> {owner.codigoRega}
                                    </span>
                                  )}
                                  {owner.telefono && (
                                    <span className="inline-flex items-center gap-1 text-gray-700">
                                      <Phone className="w-3 h-3 text-gray-400" />
                                      {owner.telefono}
                                    </span>
                                  )}
                                  {owner.email && (
                                    <span className="inline-flex items-center gap-1 text-gray-600">
                                      <Mail className="w-3 h-3 text-gray-400" />
                                      {owner.email}
                                    </span>
                                  )}
                                  {(owner.direccion || owner.municipio) && (
                                    <span className="inline-flex items-center gap-1 text-gray-600">
                                      <MapPin className="w-3 h-3 text-gray-400" />
                                      {owner.direccion ? `${owner.direccion}, ` : ''}{owner.municipio || 'Hinojos'}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {currentCampaignAnimals.length === 0 ? (
                                <p className="text-xs text-gray-400 italic py-3 text-center">
                                  Este titular no tiene animales censados en la campaña activa {activeCampaign}.
                                </p>
                              ) : (
                                <div className="space-y-4 pt-1">
                                  {equinoAnimals.length > 0 && (
                                    <div className="space-y-2">
                                      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200">
                                        <span className="text-sm leading-none" aria-hidden="true">🐎</span>
                                        <span className="text-[11px] font-extrabold uppercase tracking-wide text-emerald-900">
                                          Equinos ({equinoAnimals.length})
                                        </span>
                                      </div>
                                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                                        {equinoAnimals.map(renderAnimalCard)}
                                      </div>
                                    </div>
                                  )}

                                  {bovinoAnimals.length > 0 && (
                                    <div className="space-y-2">
                                      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200">
                                        <span className="text-sm leading-none" aria-hidden="true">🐂</span>
                                        <span className="text-[11px] font-extrabold uppercase tracking-wide text-amber-950">
                                          Bovinos ({bovinoAnimals.length})
                                        </span>
                                      </div>
                                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                                        {bovinoAnimals.map(renderAnimalCard)}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Paginador */}
        {filteredOwners.length > ITEMS_PER_PAGE && (
          <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <span className="text-gray-500 font-medium">
              {showAll ? (
                <>
                  Mostrando todos los <span className="font-bold text-gray-800">{filteredOwners.length}</span> propietarios
                </>
              ) : (
                <>
                  Mostrando <span className="font-bold text-gray-800">{(currentPage - 1) * ITEMS_PER_PAGE + 1}</span> a{' '}
                  <span className="font-bold text-gray-800">{Math.min(currentPage * ITEMS_PER_PAGE, filteredOwners.length)}</span> de{' '}
                  <span className="font-bold text-gray-800">{filteredOwners.length}</span> propietarios
                </>
              )}
            </span>

            <div className="flex items-center gap-1.5">
              {!showAll && (
                <>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="px-3 py-1.5 border border-gray-300 rounded-lg text-xs font-bold text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Anterior</span>
                  </button>
                  <span className="px-2 font-semibold text-gray-600">
                    Página {currentPage} de {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="px-3 py-1.5 border border-gray-300 rounded-lg text-xs font-bold text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1 cursor-pointer"
                  >
                    <span>Siguiente</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className={`px-3 py-1.5 border rounded-lg text-xs font-bold transition cursor-pointer ${
                  showAll
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                {showAll ? 'Paginar' : 'Ver todos'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Owner Modal */}
      {isModalOpen && (
        <OwnerModal
          owner={selectedOwnerForModal}
          associations={associations}
          activeCampaign={activeCampaign}
          campaignOwners={campaignOwners}
          allOwners={owners}
          onClose={() => setIsModalOpen(false)}
          onSave={async (owner) => {
            try {
              await onSaveOwner(owner);
              setIsModalOpen(false);
              setFeedback({
                type: 'success',
                message: selectedOwnerForModal
                  ? `Ganadero "${owner.nombreCompleto}" actualizado correctamente. Los animales asociados en la campaña ${activeCampaign} se han sincronizado con el nuevo nombre.`
                  : `Ganadero "${owner.nombreCompleto}" registrado exitosamente en la campaña ${activeCampaign}.`,
              });
              setTimeout(() => setFeedback(null), 6000);
            } catch (err: any) {
              setFeedback({
                type: 'error',
                message: err.message || 'Error al guardar el ganadero.',
              });
              throw err;
            }
          }}
        />
      )}

      {/* Delete / Reassign Animals Modal */}
      {ownerToDelete && (
        <DeleteOwnerModal
          owner={ownerToDelete}
          animals={animals}
          campaignOwners={campaignOwners}
          activeCampaign={activeCampaign}
          isDeleting={isDeleting}
          onClose={() => {
            if (isDeletingRef.current) return;
            setOwnerToDelete(null);
          }}
          onConfirm={(targetOwner) => executeDeleteOwner(ownerToDelete.id, targetOwner)}
        />
      )}

      {/* Associations Management Modal */}
      {isAssociationModalOpen && (
        <AssociationsModal
          associations={associations}
          owners={owners}
          isReadOnly={isReadOnly}
          onClose={() => setIsAssociationModalOpen(false)}
          onSaveAssociation={onSaveAssociation}
          onDeleteAssociation={onDeleteAssociation}
        />
      )}
    </div>
  );
};
