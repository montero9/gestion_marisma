import React, { useState, useMemo } from 'react';
import { Animal, AnimalType, Owner, Association, Stallion } from '../types/marisma';
import { assignProjectedStallionCodes } from '../utils/campaignMigration';
import { PaginationControls } from './PaginationControls';
import {
  Calendar,
  Users,
  Check,
  X,
  Search,
  ArrowRight,
  ArrowLeft,
  AlertTriangle,
  RefreshCw,
  Baby,
  Repeat,
  ShieldCheck,
  Sparkles,
  Info,
  Award,
  ChevronDown,
  ChevronUp,
  Edit2,
} from 'lucide-react';

export interface CampaignMigrationWizardProps {
  campaigns: string[];
  activeCampaign: string;
  animals: Animal[];
  owners: Owner[];
  stallions: Stallion[];
  associations: Association[];
  initialNewName?: string;
  onClose: () => void;
  onConfirm: (data: {
    nombre: string;
    cloneFromCampaign?: string;
    selectedOwners: Owner[];
    selectedAnimals: any[];
    selectedStallions: any[];
    setActiveImmediately: boolean;
  }) => Promise<void>;
}

export interface AnimalMigrationState {
  sourceAnimalId: string;
  tipo: 'EQUINO' | 'BOVINO';
  plazaNumero: string;
  originalPropietario: string;
  assignedPropietario: string;
  nombreAnimal: string;
  identificacion1: string;
  identificacion2?: string;
  sexo: 'H' | 'M';
  fechaNacimiento?: string;
  capa: string;
  estadoPresencia: any;
  fechaEntradaMarisma?: string;
  esSemental?: boolean;
  esPlazaVacante?: boolean;
  selected: boolean;
  hasRastra: boolean;
  mantenerRastra: boolean;
  rastra?: any;
  documentos?: any[];
}

export interface StallionMigrationState {
  sourceStallionId: string;
  tipo: 'EQUINO' | 'BOVINO';
  plazaNumero: string;
  originalPropietario: string;
  assignedPropietario: string;
  nombre: string;
  identificacionChip: string;
  ueln: string;
  fechaNacimiento: string;
  capa: string;
  estadoAprobacion: 'AUTORIZADO' | 'PENDIENTE_VALORACION' | 'NO_AUTORIZADO';
  estadoPresencia: 'DENTRO' | 'FUERA';
  zonaMarisma: string;
  observaciones: string;
  documentos?: any[];
  selected: boolean;
}

const ITEMS_PER_PAGE = 50;

function buildInitialAnimalStates(list: Animal[]): Map<string, AnimalMigrationState> {
  const map = new Map<string, AnimalMigrationState>();
  list.forEach((a) => {
    map.set(a.id, {
      sourceAnimalId: a.id,
      tipo: a.tipo,
      plazaNumero: a.plazaNumero,
      originalPropietario: a.propietario,
      assignedPropietario: a.propietario,
      nombreAnimal: a.nombreAnimal,
      identificacion1: a.identificacion1,
      identificacion2: a.identificacion2,
      sexo: a.sexo,
      fechaNacimiento: a.fechaNacimiento,
      capa: a.capa,
      estadoPresencia: a.estadoPresencia,
      fechaEntradaMarisma: a.fechaEntradaMarisma,
      esSemental: a.esSemental,
      esPlazaVacante: a.esPlazaVacante,
      selected: true,
      hasRastra: Boolean(a.rastra),
      mantenerRastra: false, // Por defecto se reinician las crías
      rastra: a.rastra,
      documentos: a.documentos,
    });
  });
  return map;
}

function buildInitialStallionStates(list: Stallion[]): Map<string, StallionMigrationState> {
  const map = new Map<string, StallionMigrationState>();
  list.forEach((s) => {
    map.set(s.id, {
      sourceStallionId: s.id,
      tipo: s.tipo,
      plazaNumero: s.plazaNumero || '',
      originalPropietario: s.propietario,
      assignedPropietario: s.propietario,
      nombre: s.nombre || '',
      identificacionChip: s.identificacionChip || '',
      ueln: s.ueln || '',
      fechaNacimiento: s.fechaNacimiento || '',
      capa: s.capa || '',
      estadoAprobacion: s.estadoAprobacion || 'AUTORIZADO',
      estadoPresencia: s.estadoPresencia === 'FUERA' ? 'FUERA' : 'DENTRO',
      zonaMarisma: s.zonaMarisma || '',
      observaciones: s.observaciones || '',
      documentos: s.documentos || [],
      selected: true,
    });
  });
  return map;
}

export const CampaignMigrationWizard: React.FC<CampaignMigrationWizardProps> = ({
  campaigns,
  activeCampaign,
  animals,
  owners,
  stallions,
  associations,
  initialNewName = '',
  onClose,
  onConfirm,
}) => {
  // 1: Campaña y Ganaderos | 2: Equino | 3: Bovino | 4: Resumen y Creación
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);
  const [visitedEquino, setVisitedEquino] = useState(false);
  const [visitedBovino, setVisitedBovino] = useState(false);

  // Step 1: Campaign Configuration
  const [newCampaignName, setNewCampaignName] = useState(initialNewName);
  const [sourceCampaign, setSourceCampaign] = useState(activeCampaign || campaigns[0] || '2025-2026');
  const [setActiveImmediately, setSetActiveImmediately] = useState(true);

  const sourceOwners = useMemo(() => {
    if (!sourceCampaign) return [];
    return owners.filter((o) => !o.campana || o.campana === sourceCampaign);
  }, [owners, sourceCampaign]);

  const [ownerStates, setOwnerStates] = useState<Map<string, { selected: boolean; asociacion: string }>>(() => {
    const map = new Map<string, { selected: boolean; asociacion: string }>();
    sourceOwners.forEach((o) => {
      map.set(o.id, { selected: true, asociacion: o.asociacion || '' });
    });
    return map;
  });

  const sourceAnimals = useMemo(() => {
    if (!sourceCampaign) return [];
    return animals.filter((a) => a.campana === sourceCampaign && !a.esPlazaVacante);
  }, [animals, sourceCampaign]);

  const sourceEquinos = useMemo(
    () => sourceAnimals.filter((a) => a.tipo === 'EQUINO'),
    [sourceAnimals]
  );
  const sourceBovinos = useMemo(
    () => sourceAnimals.filter((a) => a.tipo === 'BOVINO'),
    [sourceAnimals]
  );

  const sourceStallions = useMemo(() => {
    if (!sourceCampaign) return [];
    return stallions.filter((s) => s.campana === sourceCampaign);
  }, [stallions, sourceCampaign]);

  const sourceEquinoStallions = useMemo(
    () => sourceStallions.filter((s) => s.tipo === 'EQUINO'),
    [sourceStallions]
  );
  const sourceBovinoStallions = useMemo(
    () => sourceStallions.filter((s) => s.tipo === 'BOVINO'),
    [sourceStallions]
  );

  const [animalStates, setAnimalStates] = useState<Map<string, AnimalMigrationState>>(() =>
    buildInitialAnimalStates(sourceAnimals)
  );
  const [stallionStates, setStallionStates] = useState<Map<string, StallionMigrationState>>(() =>
    buildInitialStallionStates(sourceStallions)
  );

  // Search in Step 1 owners list
  const [ownerSearch, setOwnerSearch] = useState('');

  // Filters & pagination for Steps 2 (Equino) and 3 (Bovino)
  const [speciesOwnerFilter, setSpeciesOwnerFilter] = useState<string>('TODOS');
  const [speciesTransferFilter, setSpeciesTransferFilter] = useState<'TODOS' | 'SELECTED' | 'UNSELECTED' | 'CHANGED_OWNER'>('TODOS');
  const [speciesSearch, setSpeciesSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [showAll, setShowAll] = useState(false);

  // Accordion open state for stallions card per species
  const [stallionsOpen, setStallionsOpen] = useState<{ EQUINO: boolean; BOVINO: boolean }>({
    EQUINO: true,
    BOVINO: true,
  });

  // Lazy owner selector: only mounts <select> for the single row being edited (or orphan rows)
  const [editingOwnerRowKey, setEditingOwnerRowKey] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const resetSpeciesViewControls = () => {
    setSpeciesOwnerFilter('TODOS');
    setSpeciesTransferFilter('TODOS');
    setSpeciesSearch('');
    setCurrentPage(1);
    setShowAll(false);
    setEditingOwnerRowKey(null);
  };

  const handleSourceCampaignChange = (newSource: string) => {
    setSourceCampaign(newSource);
    setErrorMessage(null);
    setVisitedEquino(false);
    setVisitedBovino(false);
    resetSpeciesViewControls();

    if (!newSource) {
      setOwnerStates(new Map());
      setAnimalStates(new Map());
      setStallionStates(new Map());
      return;
    }

    const newSourceOwners = owners.filter((o) => !o.campana || o.campana === newSource);
    const map = new Map<string, { selected: boolean; asociacion: string }>();
    newSourceOwners.forEach((o) => {
      map.set(o.id, { selected: true, asociacion: o.asociacion || '' });
    });
    setOwnerStates(map);

    const newSourceAnimals = animals.filter((a) => a.campana === newSource && !a.esPlazaVacante);
    setAnimalStates(buildInitialAnimalStates(newSourceAnimals));

    const newSourceStallions = stallions.filter((s) => s.campana === newSource);
    setStallionStates(buildInitialStallionStates(newSourceStallions));
  };

  // Selected owners list + O(1) lookup structures
  const selectedOwnersList = useMemo(() => {
    return sourceOwners
      .filter((o) => ownerStates.get(o.id)?.selected)
      .map((o) => {
        const state = ownerStates.get(o.id);
        return {
          ...o,
          asociacion: state?.asociacion ?? o.asociacion,
        };
      });
  }, [sourceOwners, ownerStates]);

  const ownerByLowerName = useMemo(() => {
    const map = new Map<string, Owner>();
    selectedOwnersList.forEach((o) => {
      map.set(o.nombreCompleto.trim().toLowerCase(), o);
    });
    return map;
  }, [selectedOwnersList]);

  const validOwnerSet = useMemo(() => {
    return new Set(selectedOwnersList.map((o) => o.nombreCompleto.trim().toLowerCase()));
  }, [selectedOwnersList]);

  // Toggle single owner selection
  const handleToggleOwner = (ownerId: string) => {
    setOwnerStates((prev) => {
      const next = new Map(prev);
      const cur = next.get(ownerId);
      if (cur) {
        const newSelected = !cur.selected;
        next.set(ownerId, { ...cur, selected: newSelected });

        const targetOwner = sourceOwners.find((o) => o.id === ownerId);
        if (targetOwner) {
          const targetName = targetOwner.nombreCompleto.trim().toLowerCase();
          setAnimalStates((aPrev) => {
            const aNext = new Map(aPrev);
            aNext.forEach((st, id) => {
              if (st.originalPropietario.trim().toLowerCase() === targetName) {
                aNext.set(id, { ...st, selected: newSelected });
              }
            });
            return aNext;
          });
          setStallionStates((sPrev) => {
            const sNext = new Map(sPrev);
            sNext.forEach((st, id) => {
              if (st.originalPropietario.trim().toLowerCase() === targetName) {
                sNext.set(id, { ...st, selected: newSelected });
              }
            });
            return sNext;
          });
        }
      }
      return next;
    });
  };

  const handleToggleAllOwners = (select: boolean) => {
    setOwnerStates((prev) => {
      const next = new Map(prev);
      sourceOwners.forEach((o) => {
        const cur = next.get(o.id) || { selected: false, asociacion: o.asociacion || '' };
        next.set(o.id, { ...cur, selected: select });
      });
      return next;
    });

    setAnimalStates((aPrev) => {
      const aNext = new Map(aPrev);
      aNext.forEach((st, id) => {
        aNext.set(id, { ...st, selected: select });
      });
      return aNext;
    });

    setStallionStates((sPrev) => {
      const sNext = new Map(sPrev);
      sNext.forEach((st, id) => {
        sNext.set(id, { ...st, selected: select });
      });
      return sNext;
    });
  };

  const handleOwnerAsocChange = (ownerId: string, asoc: string) => {
    setOwnerStates((prev) => {
      const next = new Map(prev);
      const cur = next.get(ownerId) || { selected: true, asociacion: '' };
      next.set(ownerId, { ...cur, asociacion: asoc });
      return next;
    });
  };

  const handleToggleAnimal = (animalId: string) => {
    setAnimalStates((prev) => {
      const next = new Map(prev);
      const cur = next.get(animalId);
      if (cur) next.set(animalId, { ...cur, selected: !cur.selected });
      return next;
    });
  };

  const handleChangeAnimalOwner = (animalId: string, newOwner: string) => {
    setAnimalStates((prev) => {
      const next = new Map(prev);
      const cur = next.get(animalId);
      if (cur) next.set(animalId, { ...cur, assignedPropietario: newOwner });
      return next;
    });
  };

  const handleToggleMantenerRastra = (animalId: string) => {
    setAnimalStates((prev) => {
      const next = new Map(prev);
      const cur = next.get(animalId);
      if (cur) next.set(animalId, { ...cur, mantenerRastra: !cur.mantenerRastra });
      return next;
    });
  };

  const handleSetAllRastrasForSpecies = (species: AnimalType, mantener: boolean) => {
    setAnimalStates((prev) => {
      const next = new Map(prev);
      next.forEach((cur, id) => {
        if (cur.tipo === species && cur.hasRastra) {
          next.set(id, { ...cur, mantenerRastra: mantener });
        }
      });
      return next;
    });
  };

  const handleToggleStallion = (stallionId: string) => {
    setStallionStates((prev) => {
      const next = new Map(prev);
      const cur = next.get(stallionId);
      if (cur) next.set(stallionId, { ...cur, selected: !cur.selected });
      return next;
    });
  };

  const handleChangeStallionOwner = (stallionId: string, newOwner: string) => {
    setStallionStates((prev) => {
      const next = new Map(prev);
      const cur = next.get(stallionId);
      if (cur) next.set(stallionId, { ...cur, assignedPropietario: newOwner });
      return next;
    });
  };

  const handleSetAllStallionsForSpecies = (species: AnimalType, select: boolean) => {
    setStallionStates((prev) => {
      const next = new Map(prev);
      next.forEach((cur, id) => {
        if (cur.tipo === species) {
          next.set(id, { ...cur, selected: select });
        }
      });
      return next;
    });
  };

  // Summary counts broken down by species
  const summary = useMemo(() => {
    let equinos = 0;
    let bovinos = 0;
    let totalSelected = 0;
    let equinosChangedOwners = 0;
    let bovinosChangedOwners = 0;
    let equinoOrphans = 0;
    let bovinoOrphans = 0;

    let stallionsSelected = 0;
    let stallionsEquinos = 0;
    let stallionsBovinos = 0;
    let stallionsEquinosChangedOwners = 0;
    let stallionsBovinosChangedOwners = 0;
    let stallionsEquinoOrphans = 0;
    let stallionsBovinoOrphans = 0;

    animalStates.forEach((st) => {
      if (!st.selected) return;
      totalSelected++;
      const origLower = st.originalPropietario.trim().toLowerCase();
      const assLower = st.assignedPropietario.trim().toLowerCase();
      const isChanged = origLower !== assLower;
      const isOrphan = !validOwnerSet.has(assLower);

      if (st.tipo === 'EQUINO') {
        equinos++;
        if (isChanged) equinosChangedOwners++;
        if (isOrphan) equinoOrphans++;
      } else {
        bovinos++;
        if (isChanged) bovinosChangedOwners++;
        if (isOrphan) bovinoOrphans++;
      }
    });

    stallionStates.forEach((st) => {
      if (!st.selected) return;
      stallionsSelected++;
      const origLower = st.originalPropietario.trim().toLowerCase();
      const assLower = st.assignedPropietario.trim().toLowerCase();
      const isChanged = origLower !== assLower;
      const isOrphan = !validOwnerSet.has(assLower);

      if (st.tipo === 'EQUINO') {
        stallionsEquinos++;
        if (isChanged) stallionsEquinosChangedOwners++;
        if (isOrphan) stallionsEquinoOrphans++;
      } else {
        stallionsBovinos++;
        if (isChanged) stallionsBovinosChangedOwners++;
        if (isOrphan) stallionsBovinoOrphans++;
      }
    });

    const changedOwners = equinosChangedOwners + bovinosChangedOwners;
    const stallionsChangedOwners = stallionsEquinosChangedOwners + stallionsBovinosChangedOwners;
    const animalOrphans = equinoOrphans + bovinoOrphans;
    const stallionsOrphans = stallionsEquinoOrphans + stallionsBovinoOrphans;

    return {
      totalSelected,
      equinos,
      bovinos,
      equinosChangedOwners,
      bovinosChangedOwners,
      changedOwners,
      unselected: sourceAnimals.length - totalSelected,
      equinoOrphans,
      bovinoOrphans,
      animalOrphans,
      stallionsSelected,
      stallionsEquinos,
      stallionsBovinos,
      stallionsEquinosChangedOwners,
      stallionsBovinosChangedOwners,
      stallionsChangedOwners,
      stallionsUnselected: sourceStallions.length - stallionsSelected,
      stallionsEquinoOrphans,
      stallionsBovinoOrphans,
      stallionsOrphans,
      orphans: animalOrphans + stallionsOrphans,
      ownersCount: selectedOwnersList.length,
    };
  }, [animalStates, stallionStates, sourceAnimals.length, sourceStallions.length, validOwnerSet, selectedOwnersList.length]);

  // Correlative plaza codes for animals (HI001... / HIN001...)
  const projectedPlazas = useMemo(() => {
    const map = new Map<string, string>();
    const selectedList: {
      id: string;
      tipo: AnimalType;
      assignedPropietario: string;
      plazaNumero: string;
      nombreAnimal: string;
    }[] = [];

    animalStates.forEach((st, id) => {
      if (st.selected) {
        selectedList.push({
          id,
          tipo: st.tipo,
          assignedPropietario: st.assignedPropietario.trim().toUpperCase(),
          plazaNumero: st.plazaNumero,
          nombreAnimal: st.nombreAnimal,
        });
      }
    });

    selectedList.sort((a, b) => {
      if (a.tipo !== b.tipo) return a.tipo === 'EQUINO' ? -1 : 1;
      const compOwner = a.assignedPropietario.localeCompare(b.assignedPropietario, 'es', { sensitivity: 'base' });
      if (compOwner !== 0) return compOwner;
      const numA = parseInt((a.plazaNumero.match(/\d+/) || ['0'])[0], 10);
      const numB = parseInt((b.plazaNumero.match(/\d+/) || ['0'])[0], 10);
      if (numA !== numB) return numA - numB;
      return a.nombreAnimal.localeCompare(b.nombreAnimal, 'es', { sensitivity: 'base' });
    });

    let nextEq = 1;
    let nextBv = 1;
    selectedList.forEach((item) => {
      const prefix = item.tipo === 'BOVINO' ? 'HIN' : 'HI';
      const idx = item.tipo === 'BOVINO' ? nextBv++ : nextEq++;
      map.set(item.id, `${prefix}${String(idx).padStart(3, '0')}`);
    });

    return map;
  }, [animalStates]);

  // Correlative stallion codes (SEM01... / SEMB01...)
  const projectedStallionCodes = useMemo(() => {
    const selectedList = Array.from(stallionStates.values()).filter((st) => st.selected);
    return assignProjectedStallionCodes(selectedList);
  }, [stallionStates]);

  const isCleanCreation =
    !sourceCampaign ||
    (summary.ownersCount === 0 && summary.totalSelected === 0 && summary.stallionsSelected === 0);

  // Active species helpers for Steps 2 & 3
  const activeSpecies: AnimalType = currentStep === 3 ? 'BOVINO' : 'EQUINO';
  const activeSpeciesAnimals = activeSpecies === 'EQUINO' ? sourceEquinos : sourceBovinos;
  const activeSpeciesStallions = activeSpecies === 'EQUINO' ? sourceEquinoStallions : sourceBovinoStallions;
  const activeSpeciesHasRastras = useMemo(
    () => activeSpeciesAnimals.some((a) => Boolean(a.rastra)),
    [activeSpeciesAnimals]
  );

  const filteredSpeciesAnimals = useMemo(() => {
    if (currentStep !== 2 && currentStep !== 3) return [];
    const ownerFilterLower = speciesOwnerFilter.trim().toLowerCase();
    const q = speciesSearch.toLowerCase().trim();

    return activeSpeciesAnimals.filter((a) => {
      const st = animalStates.get(a.id);
      if (!st) return false;

      if (speciesOwnerFilter !== 'TODOS') {
        const matchOrig = a.propietario.trim().toLowerCase() === ownerFilterLower;
        const matchAss = st.assignedPropietario.trim().toLowerCase() === ownerFilterLower;
        if (!matchOrig && !matchAss) return false;
      }

      if (speciesTransferFilter === 'SELECTED' && !st.selected) return false;
      if (speciesTransferFilter === 'UNSELECTED' && st.selected) return false;
      if (speciesTransferFilter === 'CHANGED_OWNER') {
        if (!st.selected) return false;
        if (st.originalPropietario.trim().toLowerCase() === st.assignedPropietario.trim().toLowerCase()) {
          return false;
        }
      }

      if (q) {
        const matchPlaza = a.plazaNumero.toLowerCase().includes(q);
        const matchOwner =
          a.propietario.toLowerCase().includes(q) || st.assignedPropietario.toLowerCase().includes(q);
        const matchId1 = a.identificacion1.toLowerCase().includes(q);
        const matchId2 = (a.identificacion2 || '').toLowerCase().includes(q);
        const matchNombre = a.nombreAnimal.toLowerCase().includes(q);
        if (!matchPlaza && !matchOwner && !matchId1 && !matchId2 && !matchNombre) return false;
      }

      return true;
    });
  }, [currentStep, activeSpeciesAnimals, animalStates, speciesOwnerFilter, speciesTransferFilter, speciesSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredSpeciesAnimals.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedSpeciesAnimals = useMemo(() => {
    if (showAll) return filteredSpeciesAnimals;
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredSpeciesAnimals.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredSpeciesAnimals, safePage, showAll]);

  const handleSetSelectedForVisibleAnimals = (select: boolean) => {
    setAnimalStates((prev) => {
      const next = new Map(prev);
      filteredSpeciesAnimals.forEach((a) => {
        const cur = next.get(a.id);
        if (cur) next.set(a.id, { ...cur, selected: select });
      });
      return next;
    });
  };

  // Validations & Navigation
  const validateStep1 = (): boolean => {
    setErrorMessage(null);
    if (!newCampaignName.trim()) {
      setErrorMessage('Debe introducir el nombre de la nueva campaña (ej. 2028-2029).');
      return false;
    }
    const cleanName = newCampaignName.trim();
    if (campaigns.some((c) => c.toLowerCase() === cleanName.toLowerCase())) {
      setErrorMessage(`La campaña "${cleanName}" ya existe en el sistema. Elija otro nombre.`);
      return false;
    }
    const ownersWithoutAsoc = selectedOwnersList.filter((o) => !o.asociacion || !o.asociacion.trim());
    if (ownersWithoutAsoc.length > 0) {
      setErrorMessage(
        `Hay ${ownersWithoutAsoc.length} ganadero(s) seleccionado(s) sin asociación asignada (${ownersWithoutAsoc
          .map((o) => o.nombreCompleto)
          .slice(0, 3)
          .join(', ')}${ownersWithoutAsoc.length > 3 ? '...' : ''}). Debe asignarles una asociación para continuar.`
      );
      return false;
    }
    return true;
  };

  const handleProceedToEquino = () => {
    if (!validateStep1()) return;
    if (isCleanCreation) {
      setCurrentStep(4);
      return;
    }
    setVisitedEquino(true);
    resetSpeciesViewControls();
    setCurrentStep(2);
  };

  const handleProceedToBovino = () => {
    if (!validateStep1()) return;
    if (isCleanCreation) {
      setCurrentStep(4);
      return;
    }
    if (summary.equinoOrphans > 0 || summary.stallionsEquinoOrphans > 0) {
      const parts: string[] = [];
      if (summary.equinoOrphans > 0) parts.push(`${summary.equinoOrphans} equino(s)`);
      if (summary.stallionsEquinoOrphans > 0) parts.push(`${summary.stallionsEquinoOrphans} semental(es) equino(s)`);
      setErrorMessage(
        `Hay ${parts.join(' y ')} seleccionados con un titular que no continuará en la nueva campaña. Debe reasignarlos o desmarcarlos antes de pasar a Bovino.`
      );
      return;
    }
    setVisitedEquino(true);
    setVisitedBovino(true);
    resetSpeciesViewControls();
    setCurrentStep(3);
  };

  const handleProceedToSummary = () => {
    if (!validateStep1()) return;
    if (isCleanCreation) {
      setCurrentStep(4);
      return;
    }
    if (!visitedEquino) {
      setErrorMessage('Debes revisar primero el paso de Equino antes de ir al resumen final.');
      setCurrentStep(2);
      return;
    }
    if (!visitedBovino) {
      setErrorMessage('Debes revisar también el paso de Bovino antes de ir al resumen final.');
      resetSpeciesViewControls();
      setCurrentStep(3);
      return;
    }
    if (summary.orphans > 0) {
      const parts: string[] = [];
      if (summary.animalOrphans > 0) parts.push(`${summary.animalOrphans} animal(es)`);
      if (summary.stallionsOrphans > 0) parts.push(`${summary.stallionsOrphans} semental(es)`);
      setErrorMessage(
        `Hay ${parts.join(' y ')} seleccionados con un titular que no continuará en la nueva campaña. Debe reasignarlos a un titular activo o desmarcarlos.`
      );
      return;
    }
    setEditingOwnerRowKey(null);
    setCurrentStep(4);
  };

  const handleConfirmCreation = async () => {
    setErrorMessage(null);
    if (summary.orphans > 0) {
      setErrorMessage('Existen animales o sementales sin un titular válido en la nueva campaña.');
      return;
    }

    setIsSubmitting(true);
    try {
      const animalsToTransfer: any[] = [];
      animalStates.forEach((st) => {
        if (st.selected) {
          const newPlaza = projectedPlazas.get(st.sourceAnimalId) || st.plazaNumero;
          animalsToTransfer.push({
            sourceAnimalId: st.sourceAnimalId,
            tipo: st.tipo,
            plazaNumero: newPlaza,
            propietario: st.assignedPropietario.trim().toUpperCase(),
            identificacion1: st.identificacion1,
            identificacion2: st.identificacion2,
            nombreAnimal: st.nombreAnimal,
            sexo: st.sexo,
            fechaNacimiento: st.fechaNacimiento,
            capa: st.capa,
            estadoPresencia: st.estadoPresencia,
            fechaEntradaMarisma: st.fechaEntradaMarisma,
            esSemental: st.esSemental,
            esPlazaVacante: st.esPlazaVacante,
            mantenerRastra: st.mantenerRastra,
            rastra: st.rastra,
            documentos: st.documentos,
          });
        }
      });

      const stallionsToTransfer: any[] = [];
      stallionStates.forEach((st) => {
        if (st.selected) {
          const newCode = projectedStallionCodes.get(st.sourceStallionId) || st.plazaNumero;
          stallionsToTransfer.push({
            sourceStallionId: st.sourceStallionId,
            tipo: st.tipo,
            plazaNumero: newCode,
            propietario: st.assignedPropietario.trim().toUpperCase(),
            nombre: st.nombre,
            identificacionChip: st.identificacionChip,
            ueln: st.ueln,
            fechaNacimiento: st.fechaNacimiento,
            capa: st.capa,
            estadoAprobacion: st.estadoAprobacion,
            estadoPresencia: st.estadoPresencia,
            zonaMarisma: st.zonaMarisma,
            observaciones: st.observaciones,
            documentos: st.documentos,
          });
        }
      });

      await onConfirm({
        nombre: newCampaignName.trim(),
        cloneFromCampaign: sourceCampaign && !isCleanCreation ? sourceCampaign : undefined,
        selectedOwners: selectedOwnersList,
        selectedAnimals: animalsToTransfer,
        selectedStallions: stallionsToTransfer,
        setActiveImmediately,
      });
    } catch (err: any) {
      setErrorMessage(err.message || 'Error al crear la campaña y traspasar los datos.');
      setIsSubmitting(false);
    }
  };

  // Lazy owner cell renderer (renders lightweight text unless editing or orphan)
  const renderOwnerCell = (params: {
    rowKey: string;
    selected: boolean;
    originalPropietario: string;
    assignedPropietario: string;
    focusRingClass: string;
    onChangeOwner: (newOwner: string) => void;
  }) => {
    const {
      rowKey,
      selected,
      originalPropietario,
      assignedPropietario,
      focusRingClass,
      onChangeOwner,
    } = params;

    const origLower = originalPropietario.trim().toLowerCase();
    const assLower = assignedPropietario.trim().toLowerCase();
    const isOwnerChanged = origLower !== assLower;
    const isOriginalOwnerValid = validOwnerSet.has(origLower);
    const isAssignedOwnerValid = validOwnerSet.has(assLower);
    const assignedOwnerObj = ownerByLowerName.get(assLower);
    const mustShowSelect = (selected && !isAssignedOwnerValid) || editingOwnerRowKey === rowKey;

    if (mustShowSelect) {
      return (
        <div className="space-y-1">
          <select
            value={assignedPropietario}
            autoFocus={editingOwnerRowKey === rowKey}
            onBlur={() => {
              if (editingOwnerRowKey === rowKey) setEditingOwnerRowKey(null);
            }}
            onChange={(e) => {
              onChangeOwner(e.target.value);
              setEditingOwnerRowKey(null);
            }}
            disabled={!selected}
            className={`w-full text-xs px-2.5 py-1.5 border rounded-lg font-bold bg-white focus:ring-2 ${focusRingClass} ${
              !isAssignedOwnerValid
                ? 'border-rose-400 bg-rose-50 text-rose-950 ring-1 ring-rose-400'
                : isOwnerChanged
                ? 'border-indigo-400 bg-indigo-50 text-indigo-950 font-black'
                : 'border-gray-300 text-gray-900'
            }`}
          >
            {selectedOwnersList.map((o) => (
              <option key={o.id} value={o.nombreCompleto}>
                {o.nombreCompleto} (DNI: {o.dniCif})
              </option>
            ))}
            {!isAssignedOwnerValid && (
              <option value={assignedPropietario}>
                ⚠️ {assignedPropietario} (NO CONTINÚA EN LA CAMPAÑA)
              </option>
            )}
          </select>

          {!isOriginalOwnerValid && !isOwnerChanged && (
            <div className="text-[10px] text-rose-700 font-extrabold flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
              <span>Titular original no continuará. Selecciona nuevo titular.</span>
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className={`text-xs font-bold truncate ${isOwnerChanged ? 'text-indigo-950' : 'text-gray-900'}`}>
              {assignedPropietario}
            </div>
            {assignedOwnerObj?.dniCif && (
              <div className="text-[10px] text-gray-500 font-mono">DNI: {assignedOwnerObj.dniCif}</div>
            )}
          </div>
          <button
            type="button"
            disabled={!selected || selectedOwnersList.length === 0}
            onClick={() => setEditingOwnerRowKey(rowKey)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 cursor-pointer transition"
          >
            <Edit2 className="w-3 h-3" />
            <span>Cambiar</span>
          </button>
        </div>
        {isOwnerChanged && isAssignedOwnerValid && (
          <div className="text-[10px] text-indigo-800 font-bold flex items-center gap-1">
            <Repeat className="w-3 h-3 text-indigo-600 shrink-0" />
            <span className="truncate">Traspasado de: {originalPropietario}</span>
          </div>
        )}
      </div>
    );
  };

  const canJumpToSummary = isCleanCreation || (visitedEquino && visitedBovino);
  const filteredOwners = useMemo(() => {
    if (!ownerSearch.trim()) return sourceOwners;
    const q = ownerSearch.toLowerCase();
    return sourceOwners.filter(
      (ow) =>
        ow.nombreCompleto.toLowerCase().includes(q) ||
        ow.dniCif.toLowerCase().includes(q) ||
        (ow.asociacion && ow.asociacion.toLowerCase().includes(q))
    );
  }, [sourceOwners, ownerSearch]);

  const activeStepSelectedAnimals = activeSpecies === 'EQUINO' ? summary.equinos : summary.bovinos;
  const activeStepSelectedStallions =
    activeSpecies === 'EQUINO' ? summary.stallionsEquinos : summary.stallionsBovinos;
  const activeStepOrphans =
    activeSpecies === 'EQUINO'
      ? summary.equinoOrphans + summary.stallionsEquinoOrphans
      : summary.bovinoOrphans + summary.stallionsBovinoOrphans;
  const activeStepChanged =
    activeSpecies === 'EQUINO'
      ? summary.equinosChangedOwners + summary.stallionsEquinosChangedOwners
      : summary.bovinosChangedOwners + summary.stallionsBovinosChangedOwners;

  return (
    <div className="space-y-6 pb-12 animate-in fade-in duration-200">
      {/* Top Header Card */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="p-2 bg-emerald-100 text-emerald-800 rounded-xl">
              <Sparkles className="w-5 h-5 text-emerald-700" />
            </span>
            <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
              Asistente de Traspaso y Creación de Campaña
            </h1>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="self-start lg:self-center flex items-center gap-1.5 px-4 py-2 border border-gray-300 text-gray-700 hover:bg-gray-50 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer"
          >
            <X className="w-4 h-4 text-gray-500" />
            <span>Cancelar y Volver a Ajustes</span>
          </button>
        </div>

        {/* 4-Step Wizard Navigation Bar */}
        <div className="mt-6 pt-5 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Step 1 */}
          <button
            type="button"
            onClick={() => {
              setEditingOwnerRowKey(null);
              setCurrentStep(1);
            }}
            className={`p-3 rounded-xl border text-left transition flex items-center gap-3 cursor-pointer ${
              currentStep === 1
                ? 'bg-emerald-50 border-emerald-400 text-emerald-950 shadow-xs'
                : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100'
            }`}
          >
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                currentStep === 1 ? 'bg-[#008744] text-white' : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {currentStep > 1 ? <Check className="w-4 h-4" /> : '1'}
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider">Paso 1</div>
              <div className="text-sm font-extrabold text-gray-900 truncate">Campaña y Ganaderos</div>
            </div>
          </button>

          {/* Step 2: Equino */}
          <button
            type="button"
            onClick={handleProceedToEquino}
            disabled={isCleanCreation}
            className={`p-3 rounded-xl border text-left transition flex items-center gap-3 ${
              isCleanCreation
                ? 'bg-gray-50 border-gray-200 text-gray-400 opacity-60 cursor-not-allowed'
                : currentStep === 2
                ? 'bg-blue-50 border-blue-400 text-blue-950 shadow-xs cursor-pointer'
                : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100 cursor-pointer'
            }`}
          >
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                currentStep === 2
                  ? 'bg-blue-700 text-white'
                  : visitedEquino && !isCleanCreation
                  ? 'bg-blue-100 text-blue-800'
                  : 'bg-gray-200 text-gray-700'
              }`}
            >
              {visitedEquino && currentStep !== 2 && !isCleanCreation ? <Check className="w-4 h-4" /> : '2'}
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider">
                {isCleanCreation ? 'Paso 2 (Omitido)' : 'Paso 2'}
              </div>
              <div className={`text-sm font-extrabold truncate ${isCleanCreation ? 'text-gray-400' : 'text-gray-900'}`}>
                Equino ({sourceEquinoStallions.length} sem. · {sourceEquinos.length})
              </div>
            </div>
          </button>

          {/* Step 3: Bovino */}
          <button
            type="button"
            onClick={handleProceedToBovino}
            disabled={isCleanCreation}
            className={`p-3 rounded-xl border text-left transition flex items-center gap-3 ${
              isCleanCreation
                ? 'bg-gray-50 border-gray-200 text-gray-400 opacity-60 cursor-not-allowed'
                : currentStep === 3
                ? 'bg-amber-50 border-amber-400 text-amber-950 shadow-xs cursor-pointer'
                : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100 cursor-pointer'
            }`}
          >
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                currentStep === 3
                  ? 'bg-amber-600 text-white'
                  : visitedBovino && !isCleanCreation
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-gray-200 text-gray-700'
              }`}
            >
              {visitedBovino && currentStep !== 3 && !isCleanCreation ? <Check className="w-4 h-4" /> : '3'}
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider">
                {isCleanCreation ? 'Paso 3 (Omitido)' : 'Paso 3'}
              </div>
              <div className={`text-sm font-extrabold truncate ${isCleanCreation ? 'text-gray-400' : 'text-gray-900'}`}>
                Bovino ({sourceBovinoStallions.length} sem. · {sourceBovinos.length})
              </div>
            </div>
          </button>

          {/* Step 4: Resumen */}
          <button
            type="button"
            onClick={handleProceedToSummary}
            disabled={!canJumpToSummary}
            title={!canJumpToSummary ? 'Revisa antes Equino y Bovino para llegar al resumen final' : undefined}
            className={`p-3 rounded-xl border text-left transition flex items-center gap-3 ${
              !canJumpToSummary
                ? 'bg-gray-50 border-gray-200 text-gray-400 opacity-60 cursor-not-allowed'
                : currentStep === 4
                ? 'bg-emerald-50 border-emerald-400 text-emerald-950 shadow-xs cursor-pointer'
                : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100 cursor-pointer'
            }`}
          >
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                currentStep === 4 ? 'bg-[#008744] text-white' : 'bg-gray-200 text-gray-700'
              }`}
            >
              4
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider">Paso 4</div>
              <div className={`text-sm font-extrabold truncate ${!canJumpToSummary ? 'text-gray-400' : 'text-gray-900'}`}>
                Resumen y Creación
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Error banner */}
      {errorMessage && (
        <div className="p-4 bg-rose-50 border border-rose-300 rounded-2xl flex items-center gap-3 text-rose-900 font-semibold text-xs sm:text-sm animate-in fade-in">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
          <span className="flex-1">{errorMessage}</span>
          <button type="button" onClick={() => setErrorMessage(null)} className="p-1 hover:text-rose-950 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ============================================================== */}
      {/* PASO 1: DATOS BÁSICOS Y SELECCIÓN DE GANADEROS                 */}
      {/* ============================================================== */}
      {currentStep === 1 && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
              <Calendar className="w-5 h-5 text-emerald-700" />
              <span>Configuración General de la Nueva Campaña</span>
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Nombre de la Nueva Campaña *
                </label>
                <input
                  type="text"
                  value={newCampaignName}
                  onChange={(e) => setNewCampaignName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleProceedToEquino();
                    }
                  }}
                  placeholder="ej. 2028-2029"
                  className="w-full text-sm px-3.5 py-2.5 border border-gray-300 rounded-xl font-bold bg-white focus:ring-2 focus:ring-emerald-500 uppercase font-mono"
                  required
                />
                <p className="text-[11px] text-gray-500 mt-1">Formato recomendado: AÑO-AÑO (ej. 2028-2029)</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Campaña de Referencia / Origen de Datos
                </label>
                <select
                  value={sourceCampaign}
                  onChange={(e) => handleSourceCampaignChange(e.target.value)}
                  className="w-full text-sm px-3.5 py-2.5 border border-gray-300 rounded-xl font-semibold bg-white focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">Ninguna (crear campaña limpia desde cero)</option>
                  {campaigns.map((camp) => (
                    <option key={camp} value={camp}>
                      {camp} {camp === activeCampaign ? '(Campaña Activa Actual)' : ''}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-gray-500 mt-1">
                  {sourceCampaign
                    ? 'Se cargarán titulares, equinos, bovinos y sementales de esta campaña para revisarlos paso a paso'
                    : 'La nueva campaña se creará completamente limpia (0 ganaderos, 0 animales y 0 sementales)'}
                </p>
              </div>
            </div>
          </div>

          {/* Owners Selection Section */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
                  <Users className="w-5 h-5 text-emerald-700" />
                  <span>Titulares / Ganaderos a Mantener en la Nueva Campaña</span>
                </h2>
                <p className="text-xs text-gray-500">
                  {sourceCampaign
                    ? 'Marca qué ganaderos continúan este año. Es opcional: puedes desmarcarlos todos para crear una campaña limpia.'
                    : 'Has elegido crear una campaña limpia sin traspasar datos de otra campaña.'}
                </p>
              </div>

              {sourceCampaign && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleAllOwners(true)}
                    className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold rounded-lg transition cursor-pointer"
                  >
                    Marcar Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleAllOwners(false)}
                    className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold rounded-lg transition cursor-pointer"
                  >
                    Desmarcar Todos
                  </button>
                </div>
              )}
            </div>

            {!sourceCampaign ? (
              <div className="p-5 bg-emerald-50/70 border border-emerald-200 rounded-xl flex items-start gap-3 text-emerald-950">
                <Info className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div className="text-xs sm:text-sm space-y-1">
                  <p className="font-bold">Se creará una campaña completamente limpia</p>
                  <p className="text-emerald-800">
                    No se traspasará ningún ganadero, animal ni semental desde campañas anteriores.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {selectedOwnersList.length === 0 && (
                  <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-xl flex items-center gap-2.5 text-sky-900 text-xs sm:text-sm font-medium">
                    <Info className="w-4 h-4 text-sky-600 shrink-0" />
                    <span>
                      No has seleccionado ningún ganadero. Puedes continuar igualmente para crear una campaña limpia sin traspasar datos.
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-2">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={ownerSearch}
                      onChange={(e) => setOwnerSearch(e.target.value)}
                      placeholder="Buscar titular por nombre, DNI o asociación..."
                      className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-gray-300 rounded-xl bg-white"
                    />
                  </div>

                  <span className="text-xs font-extrabold text-emerald-900 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl whitespace-nowrap">
                    {selectedOwnersList.length} de {sourceOwners.length} ganaderos seleccionados
                  </span>
                </div>

                <div className="border border-gray-200 rounded-xl overflow-hidden max-h-96 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-gray-800 text-white font-bold text-xs uppercase tracking-wider">
                        <th className="py-2.5 px-3 text-center w-12">INCLUIR</th>
                        <th className="py-2.5 px-3">NOMBRE COMPLETO</th>
                        <th className="py-2.5 px-3">DNI / CIF</th>
                        <th className="py-2.5 px-3">ASOCIACIÓN EN NUEVA CAMPAÑA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 bg-white">
                      {filteredOwners.map((ow) => {
                        const state = ownerStates.get(ow.id) || { selected: true, asociacion: ow.asociacion || '' };
                        return (
                          <tr
                            key={ow.id}
                            className={`hover:bg-gray-50 transition ${state.selected ? 'bg-white' : 'bg-gray-50/70 opacity-60'}`}
                          >
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={state.selected}
                                onChange={() => handleToggleOwner(ow.id)}
                                className="w-4 h-4 text-emerald-600 rounded border-gray-300 focus:ring-emerald-500 cursor-pointer"
                              />
                            </td>
                            <td className="py-2.5 px-3 font-bold text-gray-900">
                              <span
                                onClick={() => handleToggleOwner(ow.id)}
                                className="cursor-pointer hover:text-emerald-700"
                              >
                                {ow.nombreCompleto}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-xs text-gray-600">{ow.dniCif}</td>
                            <td className="py-2.5 px-3">
                              <select
                                value={state.asociacion}
                                onChange={(e) => handleOwnerAsocChange(ow.id, e.target.value)}
                                disabled={!state.selected}
                                className={`w-full text-xs px-2.5 py-1.5 border rounded-lg font-medium focus:ring-2 focus:ring-emerald-500 disabled:bg-gray-100 disabled:text-gray-400 ${
                                  state.selected && !state.asociacion.trim()
                                    ? 'border-red-400 bg-red-50/40 text-red-700'
                                    : 'border-gray-300 bg-white'
                                }`}
                              >
                                <option value="" disabled>-- Selecciona una asociación (obligatorio) --</option>
                                {associations.map((a) => (
                                  <option key={a.id} value={a.nombre}>
                                    {a.nombre}
                                  </option>
                                ))}
                                {state.asociacion && !associations.some((a) => a.nombre === state.asociacion) && (
                                  <option value={state.asociacion}>{state.asociacion}</option>
                                )}
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-gray-100">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleProceedToEquino}
                className="flex items-center gap-2 px-6 py-2.5 bg-[#008744] hover:bg-[#00743a] text-white font-bold rounded-xl text-xs sm:text-sm shadow-sm transition cursor-pointer"
              >
                <span>
                  {isCleanCreation
                    ? 'Siguiente: Resumen (Campaña Limpia)'
                    : 'Siguiente: Revisar Equino'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* PASO 2 (EQUINO) Y PASO 3 (BOVINO)                              */}
      {/* ============================================================== */}
      {(currentStep === 2 || currentStep === 3) && (
        <div className="space-y-4">
          {/* Header Card for current species */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-black text-gray-900 flex items-center gap-2">
                  <span aria-hidden="true">{activeSpecies === 'EQUINO' ? '🐴' : '🐂'}</span>
                  <span>
                    {activeSpecies === 'EQUINO'
                      ? `Revisión de Equino para la Campaña ${newCampaignName}`
                      : `Revisión de Bovino para la Campaña ${newCampaignName}`}
                  </span>
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  {activeSpecies === 'EQUINO'
                    ? 'Revisa primero los sementales equinos y después el censo de equinos con plaza.'
                    : 'Revisa primero los sementales bovinos y después el censo de bovinos con plaza.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <span className="bg-purple-50 text-purple-900 px-3 py-1.5 rounded-xl border border-purple-200 inline-flex items-center gap-1">
                  <Award className="w-3.5 h-3.5 text-purple-700" />
                  <span>
                    {activeStepSelectedStallions} / {activeSpeciesStallions.length} Sementales
                  </span>
                </span>
                <span
                  className={`px-3 py-1.5 rounded-xl border ${
                    activeSpecies === 'EQUINO'
                      ? 'bg-blue-50 text-blue-900 border-blue-200'
                      : 'bg-amber-50 text-amber-950 border-amber-200'
                  }`}
                >
                  {activeStepSelectedAnimals} / {activeSpeciesAnimals.length}{' '}
                  {activeSpecies === 'EQUINO' ? 'Equinos con plaza' : 'Bovinos con plaza'}
                </span>
                {activeStepChanged > 0 && (
                  <span className="bg-indigo-50 text-indigo-900 px-2.5 py-1.5 rounded-xl border border-indigo-200">
                    🔄 {activeStepChanged} Cambios de titular
                  </span>
                )}
                {activeStepOrphans > 0 && (
                  <span className="bg-rose-100 text-rose-900 px-2.5 py-1.5 rounded-xl border border-rose-300 animate-pulse">
                    ⚠️ {activeStepOrphans} Sin titular válido
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* BLOQUE A: SEMENTALES DE ESTA ESPECIE */}
          {activeSpeciesStallions.length === 0 ? (
            <div className="bg-purple-50/50 border border-purple-200 rounded-xl px-4 py-3 flex items-center gap-2 text-xs sm:text-sm text-purple-900">
              <Award className="w-4 h-4 text-purple-600 shrink-0" />
              <span>
                No hay sementales {activeSpecies === 'EQUINO' ? 'equinos' : 'bovinos'} registrados en la campaña{' '}
                <strong>{sourceCampaign}</strong>.
              </span>
            </div>
          ) : (
            <div className="bg-white rounded-2xl shadow-sm border border-purple-200 overflow-hidden">
              <div className="px-4 py-3 bg-purple-50 border-b border-purple-200 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setStallionsOpen((prev) => ({
                      ...prev,
                      [activeSpecies]: !prev[activeSpecies],
                    }))
                  }
                  className="flex items-center gap-2 text-sm font-black text-purple-950 cursor-pointer"
                >
                  <Award className="w-4 h-4 text-purple-700" />
                  <span>
                    Sementales {activeSpecies === 'EQUINO' ? 'Equinos' : 'Bovinos'} ({activeStepSelectedStallions} /{' '}
                    {activeSpeciesStallions.length} marcados)
                  </span>
                  {stallionsOpen[activeSpecies] ? (
                    <ChevronUp className="w-4 h-4 text-purple-700" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-purple-700" />
                  )}
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSetAllStallionsForSpecies(activeSpecies, true)}
                    className="px-2.5 py-1 bg-white border border-purple-300 hover:bg-purple-100 text-purple-900 text-xs font-bold rounded-lg transition cursor-pointer"
                  >
                    Marcar todos
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetAllStallionsForSpecies(activeSpecies, false)}
                    className="px-2.5 py-1 bg-white border border-purple-300 hover:bg-purple-100 text-purple-900 text-xs font-bold rounded-lg transition cursor-pointer"
                  >
                    Desmarcar todos
                  </button>
                </div>
              </div>

              {stallionsOpen[activeSpecies] && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-purple-950 text-white font-bold text-[11px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 text-center w-12">TRASPASAR</th>
                        <th className="py-2.5 px-2 text-center whitespace-nowrap">NUEVO CÓDIGO</th>
                        <th className="py-2.5 px-2.5 whitespace-nowrap">CHIP / UELN</th>
                        <th className="py-2.5 px-2.5">NOMBRE</th>
                        <th className="py-2.5 px-2 whitespace-nowrap">CAPA / APROBACIÓN</th>
                        <th className="py-2.5 px-3 w-80 min-w-[260px]">
                          TITULAR EN NUEVA CAMPAÑA
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-purple-100 bg-white">
                      {activeSpeciesStallions.map((stallion) => {
                        const st = stallionStates.get(stallion.id);
                        if (!st) return null;
                        const newCode = projectedStallionCodes.get(stallion.id) || st.plazaNumero;
                        const assLower = st.assignedPropietario.trim().toLowerCase();
                        const isOwnerChanged =
                          st.originalPropietario.trim().toLowerCase() !== assLower;
                        const isAssignedOwnerValid = validOwnerSet.has(assLower);

                        return (
                          <tr
                            key={stallion.id}
                            className={`transition ${
                              !st.selected
                                ? 'bg-gray-50/70 opacity-55'
                                : !isAssignedOwnerValid
                                ? 'bg-rose-50/60 border-l-4 border-l-rose-500'
                                : isOwnerChanged
                                ? 'bg-indigo-50/40 border-l-4 border-l-indigo-500'
                                : 'hover:bg-purple-50/30'
                            }`}
                          >
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={st.selected}
                                onChange={() => handleToggleStallion(stallion.id)}
                                className="w-4 h-4 text-purple-600 rounded border-gray-300 focus:ring-purple-500 cursor-pointer"
                              />
                            </td>

                            <td className="py-2.5 px-2 text-center font-mono font-bold whitespace-nowrap">
                              {st.selected ? (
                                <div className="flex flex-col items-center gap-0.5">
                                  <span className="bg-purple-100 text-purple-950 px-2 py-0.5 rounded border border-purple-300 text-xs font-black">
                                    {newCode}
                                  </span>
                                  {newCode && st.plazaNumero && newCode !== st.plazaNumero && (
                                    <span className="text-[10px] text-gray-500 font-semibold line-through">
                                      {st.plazaNumero}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="bg-gray-100 text-gray-400 px-2 py-0.5 rounded border border-gray-200 text-xs">
                                  {st.plazaNumero || '-'}
                                </span>
                              )}
                            </td>

                            <td className="py-2.5 px-2.5 font-mono text-xs whitespace-nowrap">
                              <span className="font-bold text-gray-900">{st.identificacionChip || '-'}</span>
                              {st.ueln && <div className="text-[10px] text-gray-500">{st.ueln}</div>}
                            </td>

                            <td className="py-2.5 px-2.5 font-semibold text-gray-900 whitespace-nowrap">
                              {st.nombre || <span className="text-gray-400 italic">Sin nombre</span>}
                            </td>

                            <td className="py-2.5 px-2 whitespace-nowrap text-xs text-gray-700">
                              <div>{st.capa || '-'}</div>
                              <span className="inline-block mt-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                {st.estadoAprobacion.replace(/_/g, ' ')}
                              </span>
                            </td>

                            <td className="py-2.5 px-3">
                              {renderOwnerCell({
                                rowKey: `stallion:${stallion.id}`,
                                selected: st.selected,
                                originalPropietario: st.originalPropietario,
                                assignedPropietario: st.assignedPropietario,
                                focusRingClass: 'focus:ring-purple-500',
                                onChangeOwner: (newOwner) => handleChangeStallionOwner(stallion.id, newOwner),
                              })}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* BLOQUE B: CENSO CON PLAZA DE ESTA ESPECIE */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
            <div className="p-4 border-b border-gray-200 space-y-3 bg-gray-50/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-black text-gray-900">
                  {activeSpecies === 'EQUINO'
                    ? `Censo de Equinos con Plaza (${summary.equinos} / ${sourceEquinos.length} marcados)`
                    : `Censo de Bovinos con Plaza (${summary.bovinos} / ${sourceBovinos.length} marcados)`}
                </h3>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSetSelectedForVisibleAnimals(true)}
                    className="px-2.5 py-1.5 bg-white border border-gray-300 hover:bg-gray-100 text-gray-800 text-xs font-bold rounded-lg transition cursor-pointer"
                  >
                    Marcar Visibles
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetSelectedForVisibleAnimals(false)}
                    className="px-2.5 py-1.5 bg-white border border-gray-300 hover:bg-gray-100 text-gray-800 text-xs font-bold rounded-lg transition cursor-pointer"
                  >
                    Desmarcar Visibles
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-gray-600 whitespace-nowrap">Ganadero:</span>
                  <select
                    value={speciesOwnerFilter}
                    onChange={(e) => {
                      setSpeciesOwnerFilter(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="text-xs px-3 py-1.5 border border-gray-300 rounded-xl bg-white font-semibold max-w-[220px]"
                  >
                    <option value="TODOS">-- Todos ({sourceOwners.length}) --</option>
                    {sourceOwners.map((o) => (
                      <option key={o.id} value={o.nombreCompleto}>
                        {o.nombreCompleto}
                      </option>
                    ))}
                  </select>
                </div>

                <select
                  value={speciesTransferFilter}
                  onChange={(e) => {
                    setSpeciesTransferFilter(e.target.value as any);
                    setCurrentPage(1);
                  }}
                  className="text-xs px-3 py-1.5 border border-gray-300 rounded-xl bg-white font-semibold"
                >
                  <option value="TODOS">Estado: Todos</option>
                  <option value="SELECTED">Solo Marcados para Traspaso</option>
                  <option value="UNSELECTED">Solo NO Marcados</option>
                  <option value="CHANGED_OWNER">Solo con Cambio de Titular</option>
                </select>

                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={speciesSearch}
                    onChange={(e) => {
                      setSpeciesSearch(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder={
                      activeSpecies === 'EQUINO'
                        ? 'Buscar plaza, chip, UELN, nombre o titular...'
                        : 'Buscar plaza, crotal o titular...'
                    }
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-gray-300 rounded-xl bg-white"
                  />
                </div>
              </div>

              {activeSpeciesHasRastras && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                  <div className="flex items-center gap-2">
                    <Baby className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>
                      <strong>Rastras / Crías al pie:</strong> Por defecto se reinician para la nueva campaña.
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSetAllRastrasForSpecies(activeSpecies, false)}
                      className="px-2.5 py-1 bg-white border border-gray-300 hover:bg-gray-100 rounded-md font-semibold text-[11px] cursor-pointer"
                    >
                      Reiniciar crías
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetAllRastrasForSpecies(activeSpecies, true)}
                      className="px-2.5 py-1 bg-white border border-gray-300 hover:bg-gray-100 rounded-md font-semibold text-[11px] cursor-pointer"
                    >
                      Conservar crías
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#111827] text-white font-bold text-[11px] uppercase tracking-wider">
                    <th className="py-2.5 px-3 text-center w-12">TRASPASAR</th>
                    <th className="py-2.5 px-2 text-center whitespace-nowrap">NUEVA PLAZA</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap">
                      {activeSpecies === 'BOVINO' ? 'CROTAL' : 'CHIP / UELN'}
                    </th>
                    {activeSpecies === 'EQUINO' && <th className="py-2.5 px-2.5">NOMBRE ANIMAL</th>}
                    <th className="py-2.5 px-2 whitespace-nowrap">
                      {activeSpecies === 'BOVINO' ? 'SEXO' : 'SEXO / CAPA'}
                    </th>
                    <th className="py-2.5 px-3 w-80 min-w-[260px]">
                      TITULAR EN NUEVA CAMPAÑA
                    </th>
                    <th className="py-2.5 px-2.5 text-center whitespace-nowrap">CRÍA / RASTRA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                  {paginatedSpeciesAnimals.length === 0 ? (
                    <tr>
                      <td
                        colSpan={activeSpecies === 'EQUINO' ? 7 : 6}
                        className="py-12 text-center text-gray-500 font-semibold"
                      >
                        {activeSpeciesAnimals.length === 0
                          ? `No hay ${activeSpecies === 'EQUINO' ? 'equinos' : 'bovinos'} con plaza en la campaña ${sourceCampaign}`
                          : 'No se encontraron animales con los filtros seleccionados'}
                      </td>
                    </tr>
                  ) : (
                    paginatedSpeciesAnimals.map((animal) => {
                      const st = animalStates.get(animal.id);
                      if (!st) return null;
                      const assLower = st.assignedPropietario.trim().toLowerCase();
                      const isOwnerChanged =
                        st.originalPropietario.trim().toLowerCase() !== assLower;
                      const isAssignedOwnerValid = validOwnerSet.has(assLower);
                      const projectedPlaza = projectedPlazas.get(animal.id) || st.plazaNumero;

                      return (
                        <tr
                          key={animal.id}
                          className={`transition ${
                            !st.selected
                              ? 'bg-gray-50/70 opacity-50'
                              : !isAssignedOwnerValid
                              ? 'bg-rose-50/60 border-l-4 border-l-rose-500'
                              : isOwnerChanged
                              ? 'bg-indigo-50/40 border-l-4 border-l-indigo-500'
                              : 'hover:bg-gray-50'
                          }`}
                        >
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={st.selected}
                              onChange={() => handleToggleAnimal(animal.id)}
                              className="w-4 h-4 text-emerald-600 rounded border-gray-300 focus:ring-emerald-500 cursor-pointer"
                            />
                          </td>

                          <td className="py-2.5 px-2 text-center font-mono font-bold whitespace-nowrap">
                            {st.selected ? (
                              <div className="flex flex-col items-center gap-0.5">
                                <span className="bg-emerald-100 text-emerald-950 px-2 py-0.5 rounded border border-emerald-300 text-xs font-black">
                                  {projectedPlaza}
                                </span>
                                {projectedPlaza && projectedPlaza !== st.plazaNumero && (
                                  <span className="text-[10px] text-gray-500 font-semibold line-through">
                                    {st.plazaNumero}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="bg-gray-100 text-gray-400 px-2 py-0.5 rounded border border-gray-200 text-xs">
                                {st.plazaNumero}
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 px-2.5 font-mono text-xs whitespace-nowrap">
                            <span className="font-bold text-gray-900">{st.identificacion1 || '-'}</span>
                            {st.identificacion2 && (
                              <div className="text-[10px] text-gray-500">{st.identificacion2}</div>
                            )}
                          </td>

                          {activeSpecies === 'EQUINO' && (
                            <td className="py-2.5 px-2.5 font-semibold text-gray-900 whitespace-nowrap">
                              {st.nombreAnimal || <span className="text-gray-400 italic">Sin nombre</span>}
                            </td>
                          )}

                          <td className="py-2.5 px-2 whitespace-nowrap text-xs text-gray-700">
                            <span className="font-bold">{st.sexo}</span>
                            {activeSpecies === 'EQUINO' && st.capa ? ` · ${st.capa}` : ''}
                          </td>

                          <td className="py-2.5 px-3">
                            {renderOwnerCell({
                              rowKey: `animal:${animal.id}`,
                              selected: st.selected,
                              originalPropietario: st.originalPropietario,
                              assignedPropietario: st.assignedPropietario,
                              focusRingClass: 'focus:ring-emerald-500',
                              onChangeOwner: (newOwner) => handleChangeAnimalOwner(animal.id, newOwner),
                            })}
                          </td>

                          <td className="py-2.5 px-2.5 text-center whitespace-nowrap">
                            {st.hasRastra ? (
                              <label className="inline-flex items-center gap-1 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={st.mantenerRastra}
                                  onChange={() => handleToggleMantenerRastra(animal.id)}
                                  disabled={!st.selected}
                                  className="w-3.5 h-3.5 text-emerald-600 rounded border-gray-300"
                                />
                                <span className="text-[11px] font-semibold text-gray-700">
                                  {st.mantenerRastra ? 'Mantener cría' : 'Reiniciar'}
                                </span>
                              </label>
                            ) : (
                              <span className="text-gray-400 text-xs">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination bar */}
            {filteredSpeciesAnimals.length > 0 && (
              <div className="px-4 py-3 bg-white border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                <span>
                  Mostrando{' '}
                  <strong>
                    {showAll
                      ? `1–${filteredSpeciesAnimals.length}`
                      : `${(safePage - 1) * ITEMS_PER_PAGE + 1}–${Math.min(
                          safePage * ITEMS_PER_PAGE,
                          filteredSpeciesAnimals.length
                        )}`}
                  </strong>{' '}
                  de <strong>{filteredSpeciesAnimals.length}</strong>{' '}
                  {activeSpecies === 'EQUINO' ? 'equinos' : 'bovinos'}
                </span>
                <PaginationControls
                  currentPage={safePage}
                  totalPages={totalPages}
                  onPageChange={setCurrentPage}
                  showAll={showAll}
                  onToggleShowAll={() => {
                    setShowAll((prev) => !prev);
                    setCurrentPage(1);
                  }}
                />
              </div>
            )}

            {/* Step footer navigation */}
            <div className="p-4 bg-gray-50 border-t border-gray-200 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  resetSpeciesViewControls();
                  setCurrentStep(currentStep === 2 ? 1 : 2);
                }}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-200 bg-white border border-gray-300 rounded-xl transition cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{currentStep === 2 ? 'Volver a Ganaderos' : 'Volver a Equino'}</span>
              </button>

              <button
                type="button"
                onClick={currentStep === 2 ? handleProceedToBovino : handleProceedToSummary}
                className="flex items-center gap-2 px-6 py-2.5 bg-[#008744] hover:bg-[#00743a] text-white font-bold rounded-xl text-xs sm:text-sm shadow-sm transition cursor-pointer"
              >
                <span>
                  {currentStep === 2 ? 'Siguiente: Revisar Bovino' : 'Siguiente: Resumen Final'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* PASO 4: RESUMEN Y CONFIRMACIÓN FINAL                           */}
      {/* ============================================================== */}
      {currentStep === 4 && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 space-y-6">
            <div>
              <h2 className="text-lg font-black text-gray-900 tracking-tight flex items-center gap-2">
                <ShieldCheck className="w-6 h-6 text-emerald-700" />
                <span>Resumen Oficial de la Campaña {newCampaignName}</span>
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-1">
                Verifica el desglose definitivo antes de formalizar la creación de la nueva campaña en el censo municipal
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-xl text-center">
                <div className="text-xs font-bold text-emerald-800 uppercase">Campaña Nueva</div>
                <div className="text-lg font-black text-emerald-950 font-mono mt-1">{newCampaignName}</div>
                <div className="text-[10px] text-emerald-700 mt-0.5">
                  Origen: {sourceCampaign && !isCleanCreation ? sourceCampaign : 'Limpia (desde cero)'}
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl text-center">
                <div className="text-xs font-bold text-slate-700 uppercase">Ganaderos</div>
                <div className="text-2xl font-black text-slate-900 mt-1">{summary.ownersCount}</div>
                <div className="text-[10px] text-slate-500 mt-0.5">Titulares activos</div>
              </div>

              <div className="bg-blue-50 border border-blue-200 p-4 rounded-xl text-center">
                <div className="text-xs font-bold text-blue-800 uppercase">Equinos</div>
                <div className="text-2xl font-black text-blue-950 mt-1">{summary.equinos}</div>
                <div className="text-[10px] text-blue-600 mt-0.5">Censo caballar</div>
              </div>

              <div className="bg-amber-50 border border-amber-200 p-4 rounded-xl text-center">
                <div className="text-xs font-bold text-amber-800 uppercase">Bovinos</div>
                <div className="text-2xl font-black text-amber-950 mt-1">{summary.bovinos}</div>
                <div className="text-[10px] text-amber-700 mt-0.5">Censo vacuno</div>
              </div>

              <div className="bg-purple-50 border border-purple-200 p-4 rounded-xl text-center">
                <div className="text-xs font-bold text-purple-800 uppercase">Sementales</div>
                <div className="text-2xl font-black text-purple-950 mt-1">{summary.stallionsSelected}</div>
                <div className="text-[10px] text-purple-700 mt-0.5">
                  {summary.stallionsEquinos} eq. / {summary.stallionsBovinos} bov.
                </div>
              </div>

              <div className="bg-indigo-50 border border-indigo-200 p-4 rounded-xl text-center">
                <div className="text-xs font-bold text-indigo-800 uppercase">Traspasos</div>
                <div className="text-2xl font-black text-indigo-950 mt-1">
                  {summary.changedOwners + summary.stallionsChangedOwners}
                </div>
                <div className="text-[10px] text-indigo-700 mt-0.5">Cambio de titular</div>
              </div>

              <div className="bg-rose-50 border border-rose-200 p-4 rounded-xl text-center">
                <div className="text-xs font-bold text-rose-800 uppercase">Bajas Censo</div>
                <div className="text-2xl font-black text-rose-950 mt-1">
                  {summary.unselected + summary.stallionsUnselected}
                </div>
                <div className="text-[10px] text-rose-700 mt-0.5">
                  {summary.stallionsUnselected > 0
                    ? `${summary.unselected} anim. / ${summary.stallionsUnselected} sem.`
                    : 'No continúan'}
                </div>
              </div>
            </div>

            {isCleanCreation && (
              <div className="p-4 bg-sky-50 border border-sky-200 rounded-xl flex items-start gap-3 text-sky-950">
                <Info className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
                <div className="text-xs sm:text-sm space-y-0.5">
                  <p className="font-bold">Creación de campaña limpia</p>
                  <p className="text-sky-800">
                    La nueva campaña <strong>{newCampaignName}</strong> se creará vacía (0 ganaderos, 0 equinos, 0 bovinos y 0 sementales). No se traspasarán registros desde otras campañas.
                  </p>
                </div>
              </div>
            )}

            {(summary.changedOwners + summary.stallionsChangedOwners) > 0 && (
              <div className="bg-indigo-50/50 border border-indigo-200 rounded-xl p-4 space-y-2">
                <div className="text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                  <Repeat className="w-4 h-4 text-indigo-700" />
                  <span>
                    Detalle de Animales y Sementales con Cambio de Ganadero (
                    {summary.changedOwners + summary.stallionsChangedOwners})
                  </span>
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1 text-xs">
                  {Array.from(animalStates.values())
                    .filter(
                      (st) =>
                        st.selected &&
                        st.originalPropietario.trim().toLowerCase() !== st.assignedPropietario.trim().toLowerCase()
                    )
                    .map((st) => (
                      <div
                        key={st.sourceAnimalId}
                        className="bg-white p-2 rounded-lg border border-indigo-100 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-bold bg-slate-100 px-1.5 py-0.5 rounded text-[11px] shrink-0">
                            {projectedPlazas.get(st.sourceAnimalId) || st.plazaNumero}
                          </span>
                          <span className="font-bold text-gray-900 truncate">
                            {st.tipo === 'BOVINO' ? st.identificacion1 : st.nombreAnimal || st.identificacion1}
                          </span>
                          <span className="text-[11px] text-gray-500 font-mono shrink-0">({st.identificacion1})</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs shrink-0">
                          <span className="text-gray-500 line-through">{st.originalPropietario}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-indigo-600" />
                          <span className="font-black text-indigo-950 bg-indigo-100 px-2 py-0.5 rounded">
                            {st.assignedPropietario}
                          </span>
                        </div>
                      </div>
                    ))}
                  {Array.from(stallionStates.values())
                    .filter(
                      (st) =>
                        st.selected &&
                        st.originalPropietario.trim().toLowerCase() !== st.assignedPropietario.trim().toLowerCase()
                    )
                    .map((st) => (
                      <div
                        key={st.sourceStallionId}
                        className="bg-white p-2 rounded-lg border border-purple-200 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-bold bg-purple-100 text-purple-950 px-1.5 py-0.5 rounded text-[11px] shrink-0">
                            {projectedStallionCodes.get(st.sourceStallionId) || st.plazaNumero}
                          </span>
                          <span className="text-[10px] font-bold bg-purple-50 text-purple-800 px-1.5 py-0.5 rounded border border-purple-200 shrink-0">
                            SEMENTAL
                          </span>
                          <span className="font-bold text-gray-900 truncate">
                            {st.nombre || st.identificacionChip || 'Sin nombre'}
                          </span>
                          {st.identificacionChip && (
                            <span className="text-[11px] text-gray-500 font-mono shrink-0">
                              ({st.identificacionChip})
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs shrink-0">
                          <span className="text-gray-500 line-through">{st.originalPropietario}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-indigo-600" />
                          <span className="font-black text-indigo-950 bg-indigo-100 px-2 py-0.5 rounded">
                            {st.assignedPropietario}
                          </span>
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            <div className="p-4 bg-gray-50 border border-gray-200 rounded-xl flex items-center gap-3">
              <input
                type="checkbox"
                id="setActiveImmediately"
                checked={setActiveImmediately}
                onChange={(e) => setSetActiveImmediately(e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-gray-300 focus:ring-emerald-500 cursor-pointer"
              />
              <label htmlFor="setActiveImmediately" className="text-xs sm:text-sm font-bold text-gray-800 cursor-pointer">
                Establecer inmediatamente la campaña {newCampaignName} como la Campaña Activa de trabajo del sistema
              </label>
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-gray-200">
              <button
                type="button"
                onClick={() => {
                  resetSpeciesViewControls();
                  setCurrentStep(isCleanCreation ? 1 : 3);
                }}
                disabled={isSubmitting}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-200 bg-white border border-gray-300 rounded-xl transition disabled:opacity-50 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{isCleanCreation ? 'Volver a Configuración' : 'Volver a Bovino'}</span>
              </button>

              <button
                type="button"
                onClick={handleConfirmCreation}
                disabled={isSubmitting || summary.orphans > 0}
                className="flex items-center gap-2 px-8 py-3 bg-[#008744] hover:bg-[#00743a] text-white font-black text-sm rounded-xl shadow-md transition disabled:opacity-50 disabled:cursor-not-allowed transform active:scale-95 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>
                      {isCleanCreation
                        ? 'Creando Campaña Limpia...'
                        : 'Creando Campaña y Traspasando Censo...'}
                    </span>
                  </>
                ) : (
                  <>
                    <Check className="w-5 h-5 stroke-[2.5]" />
                    <span>
                      {isCleanCreation
                        ? `Confirmar y Crear Campaña Limpia ${newCampaignName}`
                        : `Confirmar y Crear Campaña Oficial ${newCampaignName}`}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
