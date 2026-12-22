import React, { useEffect, useMemo, useState } from 'react';
import {
  Animal,
  AnimalType,
  Association,
  Owner,
  PigganAnimalRecord,
  Stallion,
} from '../types/marisma';
import {
  computePigganComparison,
  downloadPigganExcel,
  MatchCategory,
  OwnerComparisonStatus,
  PigganMatchedItem,
} from '../utils/pigganComparison';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Filter,
  Search,
  ArrowLeftRight,
  Users,
  Building2,
} from 'lucide-react';

interface PigganComparisonPanelProps {
  especie: AnimalType;
  pigganAnimals: PigganAnimalRecord[];
  animals: Animal[];
  owners: Owner[];
  stallions: Stallion[];
  associations: Association[];
  campaigns: string[];
  activeCampaign: string;
  soloDentro?: boolean;
  onSoloDentroChange?: (value: boolean) => void;
  incluirSementales?: boolean;
  onIncluirSementalesChange?: (value: boolean) => void;
  incluirRastras?: boolean;
  onIncluirRastrasChange?: (value: boolean) => void;
}

const CATEGORY_BADGES: Record<MatchCategory, { label: string; badgeClass: string }> = {
  COINCIDENTE_EXACTO: {
    label: 'Coincidente exacto',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  DISTINTO_TITULAR: {
    label: 'Distinto titular',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  SOLO_PIGGAN: {
    label: 'Solo en PIGGAN (Sin plaza)',
    badgeClass: 'bg-red-100 text-red-800 border-red-200',
  },
  SOLO_MARISMA: {
    label: 'Solo en Marisma (Falta en PDF)',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
  },
};

const OWNER_STATUS_BADGES: Record<OwnerComparisonStatus, { label: string; badgeClass: string }> = {
  SIN_PLAZA_EN_MARISMA: {
    label: 'Sin plaza en Marisma',
    badgeClass: 'bg-red-100 text-red-800 border-red-300',
  },
  CON_DISCREPANCIAS: {
    label: 'Con discrepancias',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  SIN_ANIMALES_EN_PIGGAN: {
    label: 'Sin animales en PIGGAN',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  CUADRADO: {
    label: '100% Coincidente',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
};

const isBovinoUnderOneYear = (rawDate?: string): boolean => {
  if (!rawDate) return false;
  const s = rawDate.trim();
  let day = 0;
  let month = 0;
  let year = 0;

  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const parts = s.split('-');
    year = parseInt(parts[0], 10);
    month = parseInt(parts[1], 10);
    day = parseInt(parts[2], 10);
  } else {
    const match = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (!match) return false;
    day = parseInt(match[1], 10);
    month = parseInt(match[2], 10);
    year = parseInt(match[3], 10);
    if (match[3].length === 2) {
      year = year >= 50 ? 1900 + year : 2000 + year;
    }
  }

  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const birth = new Date(year, month - 1, day);
  if (
    birth.getFullYear() !== year ||
    birth.getMonth() !== month - 1 ||
    birth.getDate() !== day
  ) {
    return false;
  }

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const firstBirthday = new Date(year + 1, month - 1, day);
  return birth <= today && firstBirthday > today;
};

const isItemCriaOrRastra = (it: PigganMatchedItem, especie: AnimalType): boolean => {
  if (it.marisma?.fuente === 'RASTRA') return true;
  if (especie === 'BOVINO') {
    const fn = it.piggan?.fechaNacimiento || it.marisma?.fechaNacimiento;
    return isBovinoUnderOneYear(fn);
  }
  return false;
};

const formatSexLabel = (sex: string | undefined, isRastra: boolean, especie: AnimalType): string => {
  const s = (sex || '').trim().toUpperCase();
  if (isRastra) {
    const prefix = especie === 'EQUINO' ? 'RASTRA' : 'CRIA';
    return s === 'H' || s === 'M' ? `${prefix} (${s})` : prefix;
  }
  return s === 'H' || s === 'M' ? s : '';
};

const groupOwnerItems = (items: PigganMatchedItem[], especie: AnimalType) => {
  const hembras: PigganMatchedItem[] = [];
  const machos: PigganMatchedItem[] = [];
  const crias: PigganMatchedItem[] = [];
  const sinSexo: PigganMatchedItem[] = [];

  for (const it of items) {
    if (isItemCriaOrRastra(it, especie)) {
      crias.push(it);
      continue;
    }
    const sex = (it.piggan?.sexo || it.marisma?.sexo || '').trim().toUpperCase();
    if (sex === 'H') hembras.push(it);
    else if (sex === 'M') machos.push(it);
    else sinSexo.push(it);
  }

  return [
    {
      key: 'HEMBRAS',
      label: 'Hembras',
      headerClass: 'bg-pink-50/90 text-pink-900 border-pink-200',
      rowClass: 'bg-pink-50/35 hover:bg-pink-50/75',
      items: hembras,
    },
    {
      key: 'MACHOS',
      label: 'Machos',
      headerClass: 'bg-sky-50/90 text-sky-900 border-sky-200',
      rowClass: 'bg-sky-50/35 hover:bg-sky-50/75',
      items: machos,
    },
    {
      key: 'CRIAS',
      label: especie === 'EQUINO' ? 'Rastras' : 'Crías',
      headerClass: 'bg-amber-50/90 text-amber-950 border-amber-200',
      rowClass: 'bg-amber-50/40 hover:bg-amber-50/80',
      items: crias,
    },
    {
      key: 'SIN_SEXO',
      label: 'Sin sexo especificado',
      headerClass: 'bg-gray-100 text-gray-700 border-gray-200',
      rowClass: 'bg-gray-50/40 hover:bg-gray-100/60',
      items: sinSexo,
    },
  ].filter((g) => g.items.length > 0);
};

export const PigganComparisonPanel: React.FC<PigganComparisonPanelProps> = ({
  especie,
  pigganAnimals,
  animals,
  owners,
  stallions,
  associations,
  campaigns: _campaigns,
  activeCampaign,
  soloDentro: controlledSoloDentro,
  onSoloDentroChange,
  incluirSementales: controlledIncluirSementales,
  onIncluirSementalesChange,
  incluirRastras: controlledIncluirRastras,
  onIncluirRastrasChange,
}) => {
  const selectedCampaign = activeCampaign || _campaigns[0] || '2025-2026';
  const [internalSoloDentro, setInternalSoloDentro] = useState<boolean>(false);
  const [internalIncluirSementales, setInternalIncluirSementales] = useState<boolean>(true);
  const [internalIncluirRastras, setInternalIncluirRastras] = useState<boolean>(true);

  const soloDentro = controlledSoloDentro ?? internalSoloDentro;
  const setSoloDentro = (val: boolean) => {
    setInternalSoloDentro(val);
    onSoloDentroChange?.(val);
  };
  const incluirSementales = controlledIncluirSementales ?? internalIncluirSementales;
  const setIncluirSementales = (val: boolean) => {
    setInternalIncluirSementales(val);
    onIncluirSementalesChange?.(val);
  };
  const incluirRastras = controlledIncluirRastras ?? internalIncluirRastras;
  const setIncluirRastras = (val: boolean) => {
    setInternalIncluirRastras(val);
    onIncluirRastrasChange?.(val);
  };

  const [viewMode, setViewMode] = useState<'POR_TITULAR' | 'POR_ANIMAL'>('POR_TITULAR');
  const [ownerFilter, setOwnerFilter] = useState<'TODOS' | OwnerComparisonStatus>('TODOS');
  const [categoryFilter, setCategoryFilter] = useState<'TODOS' | MatchCategory>('TODOS');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedOwners, setExpandedOwners] = useState<Set<string>>(new Set());
  const [currentPage, setCurrentPage] = useState(1);
  const [showAll, setShowAll] = useState(false);
  const PAGE_SIZE = 15;

  useEffect(() => {
    setCurrentPage(1);
  }, [especie, viewMode, ownerFilter, categoryFilter, searchQuery, soloDentro, incluirSementales, incluirRastras, activeCampaign]);

  const comparison = useMemo(
    () =>
      computePigganComparison({
        especie,
        pigganAnimals,
        appAnimals: animals,
        appOwners: owners,
        appStallions: stallions,
        appAssociations: associations,
        options: {
          campana: selectedCampaign,
          soloDentro,
          incluirSementales,
          incluirRastras,
        },
      }),
    [especie, pigganAnimals, animals, owners, stallions, associations, selectedCampaign, soloDentro, incluirSementales, incluirRastras]
  );

  const toggleExpandOwner = (key: string) => {
    setExpandedOwners((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const filteredOwners = useMemo(() => {
    return comparison.owners.filter((o) => {
      if (ownerFilter !== 'TODOS' && o.status !== ownerFilter) return false;
      if (!normalizedSearch) return true;
      const inHeader =
        o.nombreDisplay.toLowerCase().includes(normalizedSearch) ||
        o.dniCif.toLowerCase().includes(normalizedSearch) ||
        (o.nombrePiggan || '').toLowerCase().includes(normalizedSearch);
      if (inHeader) return true;
      return o.items.some(
        (it) =>
          (it.piggan?.identificadorPrincipal || '').toLowerCase().includes(normalizedSearch) ||
          (it.piggan?.identificadorSecundario || '').toLowerCase().includes(normalizedSearch) ||
          (it.marisma?.identificacion1 || '').toLowerCase().includes(normalizedSearch) ||
          (it.marisma?.plazaNumero || '').toLowerCase().includes(normalizedSearch) ||
          (it.piggan?.nombre || it.marisma?.nombre || '').toLowerCase().includes(normalizedSearch)
      );
    });
  }, [comparison.owners, ownerFilter, normalizedSearch]);

  const filteredItems = useMemo(() => {
    return comparison.items.filter((it) => {
      if (categoryFilter !== 'TODOS' && it.category !== categoryFilter) return false;
      if (!normalizedSearch) return true;
      return (
        it.ownerDisplayName.toLowerCase().includes(normalizedSearch) ||
        it.ownerDniCif.toLowerCase().includes(normalizedSearch) ||
        (it.piggan?.identificadorPrincipal || '').toLowerCase().includes(normalizedSearch) ||
        (it.piggan?.identificadorSecundario || '').toLowerCase().includes(normalizedSearch) ||
        (it.piggan?.nombre || '').toLowerCase().includes(normalizedSearch) ||
        (it.marisma?.identificacion1 || '').toLowerCase().includes(normalizedSearch) ||
        (it.marisma?.plazaNumero || '').toLowerCase().includes(normalizedSearch) ||
        (it.marisma?.propietarioNombre || '').toLowerCase().includes(normalizedSearch)
      );
    });
  }, [comparison.items, categoryFilter, normalizedSearch]);

  const handleExportComparisonExcel = () => {
    const campaignSlug = selectedCampaign.replace(/[^a-zA-Z0-9-_]/g, '_');

    if (viewMode === 'POR_TITULAR') {
      const filterSuffix = ownerFilter === 'TODOS' ? '' : `_${ownerFilter.toLowerCase()}`;
      const headers = [
        'Titular / Propietario',
        'DNI / CIF',
        'Estado',
        'PIGGAN',
        'Marisma',
        'Coinciden',
        'Dist. Titular',
        'Solo PIGGAN',
        'Solo Marisma',
      ];
      const rows = filteredOwners.map((owner) => [
        owner.nombreDisplay,
        owner.dniCif || '',
        OWNER_STATUS_BADGES[owner.status].label,
        owner.totalPiggan,
        owner.totalMarisma,
        owner.coincidentesExactos,
        owner.distintoTitular,
        owner.soloPiggan,
        owner.soloMarisma,
      ]);
      void downloadPigganExcel(
        `comparativa_piggan_${especie.toLowerCase()}_${campaignSlug}_titulares${filterSuffix}.xlsx`,
        headers,
        rows,
        ownerFilter === 'TODOS' ? `Titulares ${especie}` : OWNER_STATUS_BADGES[ownerFilter].label
      );
      return;
    }

    const filterSuffix = categoryFilter === 'TODOS' ? '' : `_${categoryFilter.toLowerCase()}`;
    const headers = [
      'Estado Cruce',
      'ID Principal (Chip/Crotal)',
      'ID Secundario (TS Equina/UELN)',
      ...(especie === 'BOVINO' ? ['Fecha Nacimiento', 'Sexo'] : ['Nombre Animal', 'Fecha Nacimiento', 'Sexo']),
      'Titular PIGGAN',
      'DNI/CIF PIGGAN',
      'Plaza Marisma',
      'Fuente Marisma',
      'Estado Presencia Marisma',
      'Titular Marisma',
      'DNI/CIF Marisma',
    ];
    const rows = filteredItems.map((it) => [
      CATEGORY_BADGES[it.category].label,
      it.piggan?.identificadorPrincipal || it.marisma?.identificacion1 || '',
      it.piggan?.identificadorSecundario || it.marisma?.identificacion2 || '',
      ...(especie === 'BOVINO'
        ? [
            it.piggan?.fechaNacimiento || it.marisma?.fechaNacimiento || '',
            formatSexLabel(it.piggan?.sexo || it.marisma?.sexo, isItemCriaOrRastra(it, especie), especie),
          ]
        : [
            it.piggan?.nombre || it.marisma?.nombre || '',
            it.piggan?.fechaNacimiento || it.marisma?.fechaNacimiento || '',
            formatSexLabel(it.piggan?.sexo || it.marisma?.sexo, isItemCriaOrRastra(it, especie), especie),
          ]),
      it.piggan?.propietarioNombre || '',
      it.piggan?.propietarioDniCif || '',
      it.marisma?.plazaNumero || '',
      it.marisma?.fuente || '',
      it.marisma?.estadoPresencia || '',
      it.marisma?.propietarioNombre || '',
      it.marisma?.propietarioDniCif || '',
    ]);
    void downloadPigganExcel(
      `comparativa_piggan_${especie.toLowerCase()}_${campaignSlug}_animales${filterSuffix}.xlsx`,
      headers,
      rows,
      categoryFilter === 'TODOS' ? `Animales ${especie}` : CATEGORY_BADGES[categoryFilter].label
    );
  };

  if (pigganAnimals.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-dashed border-gray-300 p-10 text-center text-gray-500">
        Sube primero un PDF de PIGGAN para {especie} para ejecutar la comparativa contra el censo de Gestión Marisma 2.
      </div>
    );
  }

  const { summary } = comparison;
  const totalOwnersPages = Math.max(1, Math.ceil(filteredOwners.length / PAGE_SIZE));
  const safeOwnersPage = Math.min(currentPage, totalOwnersPages);
  const paginatedOwners = showAll
    ? filteredOwners
    : filteredOwners.slice((safeOwnersPage - 1) * PAGE_SIZE, safeOwnersPage * PAGE_SIZE);

  const totalItemsPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safeItemsPage = Math.min(currentPage, totalItemsPages);
  const paginatedItems = showAll
    ? filteredItems
    : filteredItems.slice((safeItemsPage - 1) * PAGE_SIZE, safeItemsPage * PAGE_SIZE);

  return (
    <div className="space-y-5">
      {/* KPIs de comparativa */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-xl border border-gray-200 p-3.5 shadow-sm">
          <div className="text-[11px] font-bold uppercase text-gray-500">Censo PIGGAN vs App</div>
          <div className="mt-1 text-lg font-extrabold text-gray-900">
            {summary.totalPiggan} <span className="text-gray-400 font-normal">/</span> {summary.totalMarisma}
          </div>
          <div className="mt-0.5 text-[11px] font-semibold text-[#008744]">
            {summary.porcentajeCoincidencia}% coincidencia exacta
          </div>
        </div>

        <div className="bg-emerald-50/70 rounded-xl border border-emerald-200 p-3.5 shadow-sm">
          <div className="text-[11px] font-bold uppercase text-emerald-800">Coincidentes exactos</div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-700">{summary.coincidentesExactos}</div>
          <div className="mt-0.5 text-[11px] text-emerald-700">Mismo ID y mismo titular</div>
        </div>

        <div className="bg-amber-50/80 rounded-xl border border-amber-200 p-3.5 shadow-sm">
          <div className="text-[11px] font-bold uppercase text-amber-800">Distinto titular</div>
          <div className="mt-1 text-2xl font-extrabold text-amber-700">{summary.distintoTitular}</div>
          <div className="mt-0.5 text-[11px] text-amber-800">Mismo animal, distinto dueño</div>
        </div>

        <div className="bg-red-50/70 rounded-xl border border-red-200 p-3.5 shadow-sm">
          <div className="text-[11px] font-bold uppercase text-red-800">Solo en PIGGAN</div>
          <div className="mt-1 text-2xl font-extrabold text-red-700">{summary.soloPiggan}</div>
          <div className="mt-0.5 text-[11px] text-red-700">No figuran en nuestra app</div>
        </div>

        <div className="bg-blue-50/70 rounded-xl border border-blue-200 p-3.5 shadow-sm">
          <div className="text-[11px] font-bold uppercase text-blue-800">Solo en Marisma</div>
          <div className="mt-1 text-2xl font-extrabold text-blue-700">{summary.soloMarisma}</div>
          <div className="mt-0.5 text-[11px] text-blue-700">Con plaza pero no en PDF</div>
        </div>

        <div className="bg-red-50 rounded-xl border border-red-300 p-3.5 shadow-sm">
          <div className="text-[11px] font-bold uppercase text-red-900">Titulares sin plaza</div>
          <div className="mt-1 text-2xl font-extrabold text-red-800">{summary.titularesSinPlaza}</div>
          <div className="mt-0.5 text-[11px] text-red-800">En PDF pero 0 plazas en app</div>
        </div>
      </div>

      {/* Barra de selector de modo + filtros + buscador */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div className="inline-flex rounded-lg bg-gray-100 p-1 self-start shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('POR_TITULAR')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition ${
                viewMode === 'POR_TITULAR'
                  ? 'bg-white text-[#008744] shadow-sm'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Por Titular / Propietario ({comparison.owners.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('POR_ANIMAL')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition ${
                viewMode === 'POR_ANIMAL'
                  ? 'bg-white text-[#008744] shadow-sm'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Por Animal / Cruce ({comparison.items.length})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-start xl:justify-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-gray-50 cursor-pointer text-[11px] font-semibold text-gray-700 hover:bg-gray-100 whitespace-nowrap">
              <input
                type="checkbox"
                checked={soloDentro}
                onChange={(e) => setSoloDentro(e.target.checked)}
                className="rounded text-[#008744] focus:ring-[#008744]"
              />
              <span>Solo animales DENTRO</span>
            </label>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-gray-50 cursor-pointer text-[11px] font-semibold text-gray-700 hover:bg-gray-100 whitespace-nowrap">
              <input
                type="checkbox"
                checked={incluirSementales}
                onChange={(e) => setIncluirSementales(e.target.checked)}
                className="rounded text-[#008744] focus:ring-[#008744]"
              />
              <span>Incluir Sementales</span>
            </label>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-gray-50 cursor-pointer text-[11px] font-semibold text-gray-700 hover:bg-gray-100 whitespace-nowrap">
              <input
                type="checkbox"
                checked={incluirRastras}
                onChange={(e) => setIncluirRastras(e.target.checked)}
                className="rounded text-[#008744] focus:ring-[#008744]"
              />
              <span>Incluir Rastras / Crías</span>
            </label>
          </div>

          <div className="relative w-full xl:w-80 shrink-0">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por titular, DNI/CIF, chip/crotal, plaza o nombre..."
              className="w-full pl-9 pr-3 py-1.5 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-[#008744] outline-none"
            />
          </div>
        </div>

        {/* Filtros específicos del modo + botón de exportar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1 text-[11px] font-bold text-gray-500 mr-1">
              <Filter className="w-3.5 h-3.5" />
              Filtrar:
            </span>

            {viewMode === 'POR_TITULAR' ? (
              <>
                {(
                  [
                    ['TODOS', `Todos (${comparison.owners.length})`],
                    ['SIN_PLAZA_EN_MARISMA', `Sin plaza en Marisma (${summary.titularesSinPlaza})`],
                    [
                      'CON_DISCREPANCIAS',
                      `Con discrepancias (${comparison.owners.filter((o) => o.status === 'CON_DISCREPANCIAS').length})`,
                    ],
                    ['SIN_ANIMALES_EN_PIGGAN', `Sin animales en PIGGAN (${summary.titularesSinAnimalesPiggan})`],
                    [
                      'CUADRADO',
                      `100% Coincidentes (${comparison.owners.filter((o) => o.status === 'CUADRADO').length})`,
                    ],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setOwnerFilter(key)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                      ownerFilter === key
                        ? 'bg-[#008744] text-white border-[#008744]'
                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </>
            ) : (
              <>
                {(
                  [
                    ['TODOS', `Todos (${comparison.items.length})`],
                    ['COINCIDENTE_EXACTO', `Coincidentes (${summary.coincidentesExactos})`],
                    ['DISTINTO_TITULAR', `Distinto titular (${summary.distintoTitular})`],
                    ['SOLO_PIGGAN', `Solo PIGGAN (${summary.soloPiggan})`],
                    ['SOLO_MARISMA', `Solo Marisma (${summary.soloMarisma})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCategoryFilter(key)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                      categoryFilter === key
                        ? 'bg-[#008744] text-white border-[#008744]'
                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </>
            )}
          </div>

          <button
            type="button"
            disabled={(viewMode === 'POR_TITULAR' ? filteredOwners.length : filteredItems.length) === 0}
            onClick={handleExportComparisonExcel}
            className="flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-xs font-bold transition shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              Exportar Comparativa (Excel) ({viewMode === 'POR_TITULAR' ? filteredOwners.length : filteredItems.length})
            </span>
          </button>
        </div>
      </div>

      {/* Tabla principal según viewMode */}
      {viewMode === 'POR_TITULAR' ? (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-gray-50 sticky top-0 z-10 text-gray-600 uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 border-b w-8"></th>
                  <th className="py-2.5 px-3 border-b">Titular / Propietario</th>
                  <th className="py-2.5 px-3 border-b">DNI / CIF</th>
                  <th className="py-2.5 px-3 border-b">Estado</th>
                  <th className="py-2.5 px-3 border-b text-center">PIGGAN</th>
                  <th className="py-2.5 px-3 border-b text-center">Marisma</th>
                  <th className="py-2.5 px-3 border-b text-center">Coinciden</th>
                  <th className="py-2.5 px-3 border-b text-center">Dist. Titular</th>
                  <th className="py-2.5 px-3 border-b text-center">Solo PIGGAN</th>
                  <th className="py-2.5 px-3 border-b text-center">Solo Marisma</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredOwners.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-gray-400">
                      No hay titulares que coincidan con el filtro actual.
                    </td>
                  </tr>
                ) : (
                  paginatedOwners.map((owner) => {
                    const isExpanded = expandedOwners.has(owner.ownerKey);
                    const badge = OWNER_STATUS_BADGES[owner.status];
                    return (
                      <React.Fragment key={owner.ownerKey}>
                        <tr
                          onClick={() => toggleExpandOwner(owner.ownerKey)}
                          className="hover:bg-gray-50 cursor-pointer transition"
                        >
                          <td className="py-2.5 px-3 text-gray-400">
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronRight className="w-4 h-4" />
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-gray-900 flex items-center gap-1.5">
                              <span>{owner.nombreDisplay}</span>
                              {owner.esEntidadAsociacion && (
                                <span
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px]"
                                  title="Entidad / Cooperativa / Asociación"
                                >
                                  <Building2 className="w-3 h-3" />
                                  Entidad
                                </span>
                              )}
                            </div>
                            {owner.nombrePiggan &&
                              owner.nombreMarisma &&
                              owner.nombrePiggan.toUpperCase() !== owner.nombreMarisma.toUpperCase() && (
                                <div className="text-[11px] text-gray-500">
                                  En PDF: {owner.nombrePiggan}
                                </div>
                              )}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-gray-700">
                            {owner.dniCif || <span className="text-gray-400">—</span>}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${badge.badgeClass}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center font-bold text-gray-900">{owner.totalPiggan}</td>
                          <td className="py-2.5 px-3 text-center font-bold text-gray-900">{owner.totalMarisma}</td>
                          <td className="py-2.5 px-3 text-center font-bold text-emerald-700">{owner.coincidentesExactos}</td>
                          <td className="py-2.5 px-3 text-center font-bold text-amber-700">{owner.distintoTitular}</td>
                          <td className="py-2.5 px-3 text-center font-bold text-red-700">{owner.soloPiggan}</td>
                          <td className="py-2.5 px-3 text-center font-bold text-blue-700">{owner.soloMarisma}</td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-gray-50/70">
                            <td colSpan={10} className="p-3 pl-10">
                              <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
                                <table className="w-full text-left border-collapse text-[11px]">
                                  <thead className="bg-gray-100 text-gray-600 uppercase">
                                    <tr>
                                      <th className="py-1.5 px-2.5">Resultado</th>
                                      <th className="py-1.5 px-2.5">Chip / Crotal</th>
                                      <th className="py-1.5 px-2.5">T.S.Equina / UELN</th>
                                      {especie === 'EQUINO' && (
                                        <th className="py-1.5 px-2.5">Nombre</th>
                                      )}
                                      <th className="py-1.5 px-2.5">Fecha Nacimiento</th>
                                      <th className="py-1.5 px-2.5 text-center">Sexo</th>
                                      <th className="py-1.5 px-2.5">Plaza Marisma</th>
                                      <th className="py-1.5 px-2.5">Observación de cruce</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-gray-100">
                                    {groupOwnerItems(owner.items, especie).map((group) => (
                                      <React.Fragment key={group.key}>
                                        <tr className={`border-y ${group.headerClass}`}>
                                          <td
                                            colSpan={especie === 'EQUINO' ? 8 : 7}
                                            className="py-1.5 px-2.5 text-[10px] font-extrabold uppercase tracking-wider"
                                          >
                                            {group.label} ({group.items.length})
                                          </td>
                                        </tr>
                                        {group.items.map((it, idx) => (
                                          <AnimalMatchRow
                                            key={`${group.key}-${idx}`}
                                            item={it}
                                            especie={especie}
                                            rowClassName={group.rowClass}
                                          />
                                        ))}
                                      </React.Fragment>
                                    ))}
                                  </tbody>
                                </table>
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
          {filteredOwners.length > PAGE_SIZE && (
            <div className="px-4 py-2.5 bg-gray-50 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
              <span>
                {showAll ? (
                  <>
                    Mostrando <strong>todos ({filteredOwners.length})</strong> titulares
                  </>
                ) : (
                  <>
                    Mostrando{' '}
                    <strong>
                      {(safeOwnersPage - 1) * PAGE_SIZE + 1}–
                      {Math.min(safeOwnersPage * PAGE_SIZE, filteredOwners.length)}
                    </strong>{' '}
                    de <strong>{filteredOwners.length}</strong> titulares
                  </>
                )}
              </span>
              <div className="flex items-center gap-2">
                {!showAll && (
                  <>
                    <button
                      type="button"
                      disabled={safeOwnersPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                    >
                      Anterior
                    </button>
                    <span className="font-bold text-gray-800">
                      Página {safeOwnersPage} de {totalOwnersPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeOwnersPage >= totalOwnersPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalOwnersPages, p + 1))}
                      className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                    >
                      Siguiente
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowAll((prev) => !prev)}
                  className={`px-2.5 py-1 rounded border font-bold transition cursor-pointer ${
                    showAll
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  {showAll ? 'Paginar' : 'Ver todos'}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-gray-50 sticky top-0 text-gray-600 uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 border-b">Estado Cruce</th>
                  <th className="py-2.5 px-3 border-b">Chip / Crotal</th>
                  <th className="py-2.5 px-3 border-b">T.S.Equina / UELN</th>
                  {especie === 'EQUINO' && (
                    <th className="py-2.5 px-3 border-b">Nombre</th>
                  )}
                  <th className="py-2.5 px-3 border-b">Fecha Nacimiento</th>
                  <th className="py-2.5 px-3 border-b text-center">Sexo</th>
                  <th className="py-2.5 px-3 border-b">Titular en PIGGAN</th>
                  <th className="py-2.5 px-3 border-b">Plaza Marisma</th>
                  <th className="py-2.5 px-3 border-b">Titular en Marisma</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {paginatedItems.map((it, idx) => {
                  const cat = CATEGORY_BADGES[it.category];
                  const isRastra = isItemCriaOrRastra(it, especie);
                  const itemSex = (it.piggan?.sexo || it.marisma?.sexo || '').trim().toUpperCase();
                  const rowTint = isRastra
                    ? 'bg-amber-50/35 hover:bg-amber-50/75'
                    : itemSex === 'H'
                    ? 'bg-pink-50/30 hover:bg-pink-50/70'
                    : itemSex === 'M'
                    ? 'bg-sky-50/30 hover:bg-sky-50/70'
                    : 'hover:bg-gray-50';
                  return (
                    <tr key={idx} className={rowTint}>
                      <td className="py-2 px-3">
                        <span className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${cat.badgeClass}`}>
                          {cat.label}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono font-semibold text-gray-900">
                        {it.piggan?.identificadorPrincipal || it.marisma?.identificacion1 || '—'}
                      </td>
                      <td className="py-2 px-3 font-mono text-gray-600">
                        {it.piggan?.identificadorSecundario || it.marisma?.identificacion2 || '—'}
                      </td>
                      {especie === 'EQUINO' && (
                        <td className="py-2 px-3 font-medium text-gray-800">
                          {it.piggan?.nombre || it.marisma?.nombre || '—'}
                        </td>
                      )}
                      <td className="py-2 px-3 font-mono text-gray-700 whitespace-nowrap">
                        {it.piggan?.fechaNacimiento || it.marisma?.fechaNacimiento || '—'}
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap">
                        <SexBadge
                          sex={it.piggan?.sexo || it.marisma?.sexo}
                          isRastra={isRastra}
                          isByAge={isRastra && it.marisma?.fuente !== 'RASTRA'}
                          especie={especie}
                        />
                      </td>
                      <td className="py-2 px-3">
                        {it.piggan ? (
                          <div>
                            <div className="font-semibold text-gray-800">{it.piggan.propietarioNombre || '—'}</div>
                            <div className="text-[10px] font-mono text-gray-500">{it.piggan.propietarioDniCif}</div>
                          </div>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-bold text-[#008744]">
                        {it.marisma ? (
                          <div>
                            <span>{it.marisma.plazaNumero}</span>
                            <span className="block text-[10px] font-normal text-gray-500">
                              {it.marisma.estadoPresencia}
                            </span>
                          </div>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        {it.marisma ? (
                          <div>
                            <div className="font-semibold text-gray-800">{it.marisma.propietarioNombre}</div>
                            <div className="text-[10px] font-mono text-gray-500">{it.marisma.propietarioDniCif}</div>
                          </div>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredItems.length === 0 && (
                  <tr>
                    <td colSpan={especie === 'EQUINO' ? 9 : 8} className="py-8 text-center text-gray-400">
                      No hay animales que coincidan con el filtro.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {filteredItems.length > PAGE_SIZE && (
            <div className="px-4 py-2.5 bg-gray-50 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
              <span>
                {showAll ? (
                  <>
                    Mostrando <strong>todos ({filteredItems.length})</strong> registros
                  </>
                ) : (
                  <>
                    Mostrando{' '}
                    <strong>
                      {(safeItemsPage - 1) * PAGE_SIZE + 1}–
                      {Math.min(safeItemsPage * PAGE_SIZE, filteredItems.length)}
                    </strong>{' '}
                    de <strong>{filteredItems.length}</strong> registros
                  </>
                )}
              </span>
              <div className="flex items-center gap-2">
                {!showAll && (
                  <>
                    <button
                      type="button"
                      disabled={safeItemsPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                    >
                      Anterior
                    </button>
                    <span className="font-bold text-gray-800">
                      Página {safeItemsPage} de {totalItemsPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeItemsPage >= totalItemsPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalItemsPages, p + 1))}
                      className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                    >
                      Siguiente
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowAll((prev) => !prev)}
                  className={`px-2.5 py-1 rounded border font-bold transition cursor-pointer ${
                    showAll
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  {showAll ? 'Paginar' : 'Ver todos'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const SexBadge: React.FC<{
  sex?: string;
  isRastra?: boolean;
  isByAge?: boolean;
  especie?: AnimalType;
}> = ({ sex, isRastra = false, isByAge = false, especie = 'EQUINO' }) => {
  const s = (sex || '').trim().toUpperCase();
  if (isRastra) {
    const label = formatSexLabel(s, true, especie);
    const ageNote = isByAge ? ' (< 1 año)' : '';
    return (
      <span
        className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-950 border border-amber-300 whitespace-nowrap"
        title={
          s === 'H'
            ? `${especie === 'EQUINO' ? 'Rastra' : 'Cría'} hembra${ageNote}`
            : s === 'M'
            ? `${especie === 'EQUINO' ? 'Rastra' : 'Cría'} macho${ageNote}`
            : `${especie === 'EQUINO' ? 'Rastra' : 'Cría'}${ageNote}`
        }
      >
        {label}
      </span>
    );
  }
  if (s === 'H') {
    return (
      <span
        className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-pink-100 text-pink-800 border border-pink-200"
        title="Hembra"
      >
        H
      </span>
    );
  }
  if (s === 'M') {
    return (
      <span
        className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-100 text-sky-800 border border-sky-200"
        title="Macho"
      >
        M
      </span>
    );
  }
  return <span className="text-gray-400">—</span>;
};

const AnimalMatchRow: React.FC<{
  item: PigganMatchedItem;
  especie: AnimalType;
  rowClassName?: string;
}> = ({ item, especie, rowClassName = 'hover:bg-gray-50' }) => {
  const cat = CATEGORY_BADGES[item.category];
  return (
    <tr className={rowClassName}>
      <td className="py-1.5 px-2.5">
        <span className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${cat.badgeClass}`}>
          {cat.label}
        </span>
      </td>
      <td className="py-1.5 px-2.5 font-mono font-semibold text-gray-900">
        {item.piggan?.identificadorPrincipal || item.marisma?.identificacion1 || '—'}
      </td>
      <td className="py-1.5 px-2.5 font-mono text-gray-600">
        {item.piggan?.identificadorSecundario || item.marisma?.identificacion2 || '—'}
      </td>
      {especie === 'EQUINO' && (
        <td className="py-1.5 px-2.5 text-gray-800">
          {item.piggan?.nombre || item.marisma?.nombre || '—'}
        </td>
      )}
      <td className="py-1.5 px-2.5 font-mono text-gray-700 whitespace-nowrap">
        {item.piggan?.fechaNacimiento || item.marisma?.fechaNacimiento || '—'}
      </td>
      <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
        <SexBadge
          sex={item.piggan?.sexo || item.marisma?.sexo}
          isRastra={isItemCriaOrRastra(item, especie)}
          isByAge={isItemCriaOrRastra(item, especie) && item.marisma?.fuente !== 'RASTRA'}
          especie={especie}
        />
      </td>
      <td className="py-1.5 px-2.5 font-bold text-[#008744]">
        {item.marisma ? `${item.marisma.plazaNumero} (${item.marisma.estadoPresencia || ''})` : 'Sin plaza'}
      </td>
      <td className="py-1.5 px-2.5 text-gray-600">
        {item.category === 'COINCIDENTE_EXACTO' && (
          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
            <CheckCircle2 className="w-3 h-3" /> Coincide ({item.matchedBy === 'IDENTIFICADOR_SECUNDARIO' ? 'por TS/UELN' : 'por Chip/Crotal'})
          </span>
        )}
        {item.category === 'DISTINTO_TITULAR' && (
          <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
            <AlertTriangle className="w-3 h-3" /> En PIGGAN: {item.piggan?.propietarioNombre} ({item.piggan?.propietarioDniCif}) vs Marisma: {item.marisma?.propietarioNombre}
          </span>
        )}
        {item.category === 'SOLO_PIGGAN' && 'Presente en PDF PIGGAN, no encontrado en el censo de Marisma'}
        {item.category === 'SOLO_MARISMA' && 'Registrado en Marisma, ausente en el último PDF subido'}
      </td>
    </tr>
  );
};
