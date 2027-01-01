import React, { useState, useEffect, useMemo, Suspense, useRef, useCallback } from 'react';
import { Animal, AnimalDocument, AnimalType, Owner, Stallion, Movement, User, Association, CampaignSaneamientoDates, CampaignSaneamientosMap } from './types/marisma';
import { exportAnimalsToExcelCSV } from './utils/csvExport';
import { ApiService } from './services/apiService';
import { notifyTabsDataChanged, subscribeToTabSync, TabSyncScope } from './utils/tabSync';
import { Header, NavTab } from './components/Header';
import { Footer } from './components/Footer';
import { AnimalTable } from './components/AnimalTable';
import type { PlazaPrefillData } from './components/AnimalModal';
import type { ReorderPlazasPayload } from './components/ReorderPlazasModal';
import type { PigganTopTab, PigganSpeciesSubTab } from './components/PigganView';
import type { SettingsSection } from './components/SettingsView';
import { LoginModal } from './components/LoginModal';
import { ServerStatusBanner } from './components/ServerStatusBanner';
import { HinojosLogo } from './components/HinojosLogo';
import { MunicipalModal } from './components/MunicipalModal';
import { dialogService } from './services/dialogService';
import {
  getInitialRouteState,
  pathToRouteState,
  updateBrowserUrl,
  SubView,
} from './utils/navigation';
import { Loader2 } from 'lucide-react';

// Vistas y modales pesados cargados bajo demanda (Code Splitting - B6)
const AnimalModal = React.lazy(() =>
  import('./components/AnimalModal').then((m) => ({ default: m.AnimalModal }))
);
const AnimalDetailModal = React.lazy(() =>
  import('./components/AnimalDetailModal').then((m) => ({ default: m.AnimalDetailModal }))
);
const MovementModal = React.lazy(() =>
  import('./components/MovementModal').then((m) => ({ default: m.MovementModal }))
);
const BatchDocumentModal = React.lazy(() =>
  import('./components/BatchDocumentModal').then((m) => ({ default: m.BatchDocumentModal }))
);
const OwnersView = React.lazy(() =>
  import('./components/OwnersView').then((m) => ({ default: m.OwnersView }))
);
const StallionsView = React.lazy(() =>
  import('./components/StallionsView').then((m) => ({ default: m.StallionsView }))
);
const HistoryMovementsView = React.lazy(() =>
  import('./components/HistoryMovementsView').then((m) => ({ default: m.HistoryMovementsView }))
);
const EntradasView = React.lazy(() =>
  import('./components/EntradasView').then((m) => ({ default: m.EntradasView }))
);
const PigganView = React.lazy(() =>
  import('./components/PigganView').then((m) => ({ default: m.PigganView }))
);
const SettingsView = React.lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const AssignPlazaModal = React.lazy(() =>
  import('./components/AssignPlazaModal').then((m) => ({ default: m.AssignPlazaModal }))
);
const RestoreAnimalModal = React.lazy(() =>
  import('./components/RestoreAnimalModal').then((m) => ({ default: m.RestoreAnimalModal }))
);
const CampaignMigrationWizard = React.lazy(() =>
  import('./components/CampaignMigrationWizard').then((m) => ({ default: m.CampaignMigrationWizard }))
);

const TabLoadingFallback: React.FC = () => (
  <div className="flex items-center justify-center py-20 text-emerald-800">
    <div className="flex items-center gap-3 bg-white border border-gray-200 px-5 py-3.5 rounded-xl shadow-xs">
      <Loader2 className="w-5 h-5 animate-spin text-emerald-700" aria-hidden="true" />
      <span className="text-sm font-semibold text-gray-700">Cargando módulo…</span>
    </div>
  </div>
);

const ModalLoadingFallback: React.FC = () => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-[1px]">
    <div className="flex items-center gap-2.5 bg-white border border-gray-200 px-4 py-3 rounded-xl shadow-lg">
      <Loader2 className="w-4 h-4 animate-spin text-emerald-700" aria-hidden="true" />
      <span className="text-xs font-bold text-gray-700">Abriendo ventana…</span>
    </div>
  </div>
);

export default function App() {
  // Navigation & Routing - Soporte para URLs limpias y persistencia solo de sesión
  const initialRoute = useMemo(() => getInitialRouteState(), []);
  const [currentTab, setCurrentTab] = useState<NavTab>(initialRoute.tab);
  const [equinoSubView, setEquinoSubView] = useState<'TABLA' | 'SEMENTALES'>(
    initialRoute.tab === 'EQUINO' ? (initialRoute.subView || 'TABLA') : 'TABLA'
  );
  const [bovinoSubView, setBovinoSubView] = useState<'TABLA' | 'SEMENTALES'>(
    initialRoute.tab === 'BOVINO' ? (initialRoute.subView || 'TABLA') : 'TABLA'
  );
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(
    initialRoute.tab === 'AJUSTES' ? (initialRoute.settingsSection || 'ESTADISTICAS') : 'ESTADISTICAS'
  );
  const [pigganTab, setPigganTab] = useState<PigganTopTab>(
    initialRoute.tab === 'PIGGAN' ? (initialRoute.pigganTab || 'EQUINO') : 'EQUINO'
  );
  const [pigganSubTab, setPigganSubTab] = useState<PigganSpeciesSubTab>(
    initialRoute.tab === 'PIGGAN' ? (initialRoute.pigganSubTab || 'COMPARATIVA') : 'COMPARATIVA'
  );

  // Escuchar flechas Atrás y Adelante del navegador (popstate)
  useEffect(() => {
    const handlePopState = () => {
      const state = pathToRouteState(window.location.pathname);
      setCurrentTab(state.tab);
      if (state.tab === 'EQUINO') {
        setEquinoSubView(state.subView || 'TABLA');
      } else if (state.tab === 'BOVINO') {
        setBovinoSubView(state.subView || 'TABLA');
      } else if (state.tab === 'PIGGAN') {
        setPigganTab(state.pigganTab || 'EQUINO');
        if (state.pigganSubTab) {
          setPigganSubTab(state.pigganSubTab);
        }
      } else if (state.tab === 'AJUSTES') {
        setSettingsSection(state.settingsSection || 'ESTADISTICAS');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Asegurar la URL correspondiente en el montaje inicial
  useEffect(() => {
    updateBrowserUrl(
      {
        tab: currentTab,
        subView: currentTab === 'EQUINO' ? equinoSubView : currentTab === 'BOVINO' ? bovinoSubView : undefined,
        settingsSection: currentTab === 'AJUSTES' ? settingsSection : undefined,
        pigganTab: currentTab === 'PIGGAN' ? pigganTab : undefined,
        pigganSubTab: currentTab === 'PIGGAN' && pigganTab !== 'CONFIG_IA' ? pigganSubTab : undefined,
      },
      true
    );
  }, []);

  const handleSelectTab = (tab: NavTab) => {
    if (tab === 'PIGGAN' && currentUser && currentUser.rol !== 'ADMINISTRADOR') {
      return;
    }
    setCurrentTab(tab);
    let subView: SubView = 'TABLA';
    let sec = settingsSection;
    if (tab === 'EQUINO') {
      setEquinoSubView('TABLA');
      subView = 'TABLA';
    } else if (tab === 'BOVINO') {
      setBovinoSubView('TABLA');
      subView = 'TABLA';
    } else if (tab === 'AJUSTES') {
      sec = settingsSection || 'ESTADISTICAS';
    }
    updateBrowserUrl({
      tab,
      subView: (tab === 'EQUINO' || tab === 'BOVINO') ? subView : undefined,
      settingsSection: tab === 'AJUSTES' ? sec : undefined,
      pigganTab: tab === 'PIGGAN' ? pigganTab : undefined,
      pigganSubTab: tab === 'PIGGAN' && pigganTab !== 'CONFIG_IA' ? pigganSubTab : undefined,
    });
  };

  const handleSelectSettingsSection = (sec: SettingsSection) => {
    setSettingsSection(sec);
    updateBrowserUrl({
      tab: 'AJUSTES',
      settingsSection: sec,
    });
  };

  const handleSelectPigganTab = (nextTab: PigganTopTab) => {
    setPigganTab(nextTab);
    updateBrowserUrl({
      tab: 'PIGGAN',
      pigganTab: nextTab,
      pigganSubTab: nextTab !== 'CONFIG_IA' ? pigganSubTab : undefined,
    });
  };

  const handleSelectPigganSubTab = (nextSubTab: PigganSpeciesSubTab) => {
    setPigganSubTab(nextSubTab);
    updateBrowserUrl({
      tab: 'PIGGAN',
      pigganTab,
      pigganSubTab: pigganTab !== 'CONFIG_IA' ? nextSubTab : undefined,
    });
  };
  const [stallionsInitialType, setStallionsInitialType] = useState<'TODOS' | 'EQUINO' | 'BOVINO'>('TODOS');
  const [activeCampaign, setActiveCampaign] = useState<string>('2025-2026');
  const [campaigns, setCampaigns] = useState<string[]>([]);
  const [campaignSaneamientos, setCampaignSaneamientos] = useState<CampaignSaneamientosMap>({});
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Core Data
  const [animals, setAnimals] = useState<Animal[]>([]);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [associations, setAssociations] = useState<Association[]>([]);
  const [stallions, setStallions] = useState<Stallion[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);

  // User & Auth
  const [users, setUsers] = useState<User[]>([]);
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  // Modals
  const [isAnimalModalOpen, setIsAnimalModalOpen] = useState(false);
  const [editingAnimal, setEditingAnimal] = useState<Animal | null>(null);
  const [animalModalPrefill, setAnimalModalPrefill] = useState<PlazaPrefillData | null>(null);
  const [animalModalInitialTab, setAnimalModalInitialTab] = useState<
    'DATOS' | 'RASTRA' | 'DOCUMENTOS' | 'ANOTACIONES' | 'MOVIMIENTOS'
  >('DATOS');
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [viewingAnimal, setViewingAnimal] = useState<Animal | null>(null);
  const [isMovementModalOpen, setIsMovementModalOpen] = useState(false);
  const [movementTargetAnimal, setMovementTargetAnimal] = useState<Animal | null>(null);
  const [movementTargetStallion, setMovementTargetStallion] = useState<Stallion | null>(null);
  const [focusedStallionId, setFocusedStallionId] = useState<string | null>(null);
  const [batchDocConfig, setBatchDocConfig] = useState<{
    isOpen: boolean;
    defaultEspecieFilter?: 'TODOS' | 'EQUINO' | 'BOVINO' | 'SEMENTAL';
    initialOwnerName?: string;
    existingDoc?: AnimalDocument | null;
    sourceEntityId?: string;
  }>({ isOpen: false });
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [assigningVacantPlaza, setAssigningVacantPlaza] = useState<Animal | null>(null);
  const [restoringAnimalData, setRestoringAnimalData] = useState<{
    animal: Animal;
    movement: Movement;
  } | null>(null);
  const [isNewCampaignWizardOpen, setIsNewCampaignWizardOpen] = useState(false);
  const [wizardInitialCampaignName, setWizardInitialCampaignName] = useState('');

  // Control de carga por campaña activa vs histórico completo (B9)
  const allCampaignsLoadedRef = useRef<boolean>(false);
  const loadingAllRef = useRef<Promise<void> | null>(null);
  const isAuthenticatedRef = useRef<boolean>(false);

  useEffect(() => {
    isAuthenticatedRef.current = Boolean(currentUser);
  }, [currentUser]);

  const getCampaignFilterForRefresh = () =>
    allCampaignsLoadedRef.current ? undefined : activeCampaign;

  const getBootstrapScopeForRefresh = (): 'active' | 'all' =>
    allCampaignsLoadedRef.current ? 'all' : 'active';

  // Cargar datos desde Supabase PostgreSQL vía ApiService (Fuente única de verdad)
  // La sesión se valida siempre contra el backend mediante cookie HttpOnly (marisma_session).
  const loadAllData = async (
    isInitial = false,
    options?: { campana?: string; scope?: 'active' | 'all' }
  ) => {
    if (isInitial) {
      setIsLoading(true);
    }
    try {
      let validUser: User | null = null;

      try {
        const authRes = isInitial
          ? await ApiService.getMe({ timeoutMs: 8000, maxRetries: 2 })
          : await ApiService.getMe();
        const me = (authRes as any)?.user || authRes;
        if (me && me.id) {
          validUser = me;
          setCurrentUser(me);
          ApiService.setCurrentUser(me);
          isAuthenticatedRef.current = true;
        }
      } catch (authErr: any) {
        const status = authErr?.status;
        if (status === 401 || status === 403 || !isAuthenticatedRef.current) {
          ApiService.setCurrentUser(null);
          setCurrentUser(null);
          isAuthenticatedRef.current = false;
          allCampaignsLoadedRef.current = false;
          return;
        }
        // Si ya había una sesión autenticada en memoria en esta pestaña y hay microcorte, conservarla
        const activeMemUser = ApiService.getCurrentUser();
        if (!activeMemUser) {
          setCurrentUser(null);
          isAuthenticatedRef.current = false;
          allCampaignsLoadedRef.current = false;
          return;
        }
        validUser = activeMemUser;
      }

      if (!validUser) {
        ApiService.setCurrentUser(null);
        setCurrentUser(null);
        isAuthenticatedRef.current = false;
        allCampaignsLoadedRef.current = false;
        return;
      }

      const requestedScope = options?.scope ?? (allCampaignsLoadedRef.current ? 'all' : 'active');
      const data = await ApiService.getBootstrap({
        campana: options?.campana || validUser.campanaActiva,
        scope: requestedScope,
      });
      allCampaignsLoadedRef.current = data.scope === 'all' || data.campaigns.length <= 1;
      setAnimals(data.animals);
      setOwners(data.owners);
      setAssociations(data.associations);
      setStallions(data.stallions);
      setMovements(data.movements);
      setCampaigns(data.campaigns);
      setCampaignSaneamientos(data.campaignSaneamientos || {});
      setUsers(data.users);

      let effectiveActiveCamp = data.activeCampaign;
      if (validUser.campanaActiva && data.campaigns.includes(validUser.campanaActiva)) {
        effectiveActiveCamp = validUser.campanaActiva;
      }
      if (!data.campaigns.includes(effectiveActiveCamp) && data.campaigns.length > 0) {
        effectiveActiveCamp = data.campaigns[0];
      }

      setActiveCampaign(effectiveActiveCamp);
    } catch (err) {
      console.error('Error al conectar con la base de datos municipal:', err);
      if (isInitial) {
        setCurrentUser(null);
        isAuthenticatedRef.current = false;
        allCampaignsLoadedRef.current = false;
      }
    } finally {
      if (isInitial) {
        setIsLoading(false);
      }
    }
  };

  const ensureAllCampaignsLoaded = useCallback(async () => {
    if (allCampaignsLoadedRef.current || !isAuthenticatedRef.current) return;
    if (loadingAllRef.current) {
      await loadingAllRef.current;
      return;
    }

    loadingAllRef.current = (async () => {
      try {
        const data = await ApiService.getBootstrap({ scope: 'all' });
        setAnimals(data.animals);
        setOwners(data.owners);
        setAssociations(data.associations);
        setStallions(data.stallions);
        setMovements(data.movements);
        setCampaigns(data.campaigns);
        setUsers(data.users);
        allCampaignsLoadedRef.current = true;
      } catch (err) {
        console.warn('Error cargando el histórico completo de campañas:', err);
      } finally {
        loadingAllRef.current = null;
      }
    })();

    await loadingAllRef.current;
  }, []);

  useEffect(() => {
    loadAllData(true, { scope: 'active' });
  }, []);

  // Cargar histórico completo bajo demanda solo en vistas/modales que cruzan campañas
  useEffect(() => {
    if (!currentUser || allCampaignsLoadedRef.current || campaigns.length <= 1) return;
    const needsAll =
      currentTab === 'HISTORICO' ||
      currentTab === 'AJUSTES' ||
      currentTab === 'PROPIETARIOS' ||
      (currentTab === 'EQUINO' && equinoSubView === 'SEMENTALES') ||
      (currentTab === 'BOVINO' && bovinoSubView === 'SEMENTALES') ||
      isAnimalModalOpen ||
      isDetailModalOpen;
    if (needsAll) {
      ensureAllCampaignsLoaded();
    }
  }, [
    currentUser,
    campaigns.length,
    currentTab,
    equinoSubView,
    bovinoSubView,
    isAnimalModalOpen,
    isDetailModalOpen,
    ensureAllCampaignsLoaded,
  ]);

  // Handler for campaign switch
  const handleChangeCampaign = async (campana: string) => {
    setActiveCampaign(campana);
    // 1. Guardar preferencia en el perfil del usuario activo
    if (currentUser) {
      try {
        await ApiService.setUserActiveCampaign(campana);
        const updatedUser = { ...currentUser, campanaActiva: campana };
        setCurrentUser(updatedUser);
        ApiService.setCurrentUser(updatedUser);
      } catch (e) {
        console.warn('Error al guardar campaña activa del usuario:', e);
      }
    }
    // 2. Solo ADMINISTRADOR sincroniza la configuración global del servidor
    if (currentUser?.rol === 'ADMINISTRADOR') {
      try {
        await ApiService.setActiveCampaign(campana);
      } catch (e) {
        console.warn('Error al sincronizar campaña activa global:', e);
      }
    }
    // 3. Si aún no están cargadas todas las campañas en memoria, traer solo la campaña elegida
    try {
      if (!allCampaignsLoadedRef.current) {
        const b = await ApiService.getBootstrap({ campana, scope: 'active' });
        setAnimals(b.animals);
        setOwners(b.owners);
        setStallions(b.stallions);
        setMovements(b.movements);
        setAssociations(b.associations);
        setCampaigns(b.campaigns);
        setCampaignSaneamientos(b.campaignSaneamientos || {});
        setUsers(b.users);
        allCampaignsLoadedRef.current = b.scope === 'all' || b.campaigns.length <= 1;
      }
    } catch (e) {
      console.warn('Error al cargar datos de la campaña seleccionada:', e);
    }
  };

  const pendingSyncScopesRef = React.useRef<Set<TabSyncScope>>(new Set());
  const syncTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sincronización instantánea entre pestañas del mismo navegador (sin cerrar modales ni perder filtros)
  useEffect(() => {
    if (!currentUser) return;
    return subscribeToTabSync((scopes) => {
      for (const s of scopes) {
        pendingSyncScopesRef.current.add(s);
      }
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(async () => {
        const requested = new Set(pendingSyncScopesRef.current);
        pendingSyncScopesRef.current.clear();
        syncTimerRef.current = null;

        if (requested.has('auth_logout')) {
          ApiService.setCurrentUser(null);
          setCurrentUser(null);
          isAuthenticatedRef.current = false;
          allCampaignsLoadedRef.current = false;
          loadingAllRef.current = null;
          setCurrentTab('EQUINO');
          setEquinoSubView('TABLA');
          updateBrowserUrl({ tab: 'EQUINO', subView: 'TABLA' }, true);
          return;
        }
        if (requested.has('auth_changed')) {
          allCampaignsLoadedRef.current = false;
          await loadAllData(false, { scope: 'active' });
          return;
        }

        if (!isAuthenticatedRef.current) return;
        try {
          const campFilter = getCampaignFilterForRefresh();
          if (requested.has('all')) {
            const b = await ApiService.getBootstrap({
              campana: campFilter,
              scope: getBootstrapScopeForRefresh(),
            });
            setAnimals(b.animals);
            setOwners(b.owners);
            setAssociations(b.associations);
            setStallions(b.stallions);
            setMovements(b.movements);
            setCampaigns(b.campaigns);
            setCampaignSaneamientos(b.campaignSaneamientos || {});
            setUsers(b.users);
            allCampaignsLoadedRef.current = b.scope === 'all' || b.campaigns.length <= 1;
            return;
          }

          const tasks: Promise<void>[] = [];
          if (requested.has('animals')) {
            tasks.push(ApiService.getAnimals(campFilter).then(setAnimals));
          }
          if (requested.has('owners')) {
            tasks.push(ApiService.getOwners(campFilter).then(setOwners));
          }
          if (requested.has('stallions')) {
            tasks.push(ApiService.getStallions(campFilter).then(setStallions));
          }
          if (requested.has('movements')) {
            tasks.push(ApiService.getMovements(campFilter).then(setMovements));
          }
          if (requested.has('associations')) {
            tasks.push(ApiService.getAssociations().then(setAssociations));
          }
          await Promise.all(tasks);
        } catch (err) {
          console.warn('Error sincronizando datos desde otra pestaña:', err);
        }
      }, 150);
    });
  }, [currentUser, activeCampaign]);

  const handleAddCampaign = async (
    campana: string,
    cloneFrom?: string,
    selectedOwners?: Owner[],
    selectedAnimals?: any[],
    setActiveImmediately: boolean = true,
    selectedStallions?: any[]
  ) => {
    try {
      await ApiService.addCampaign(
        campana,
        cloneFrom,
        selectedOwners,
        selectedAnimals,
        setActiveImmediately,
        selectedStallions
      );
      if (setActiveImmediately) {
        try {
          await ApiService.setUserActiveCampaign(campana);
        } catch {}
      }
      await loadAllData(false);
      if (setActiveImmediately) {
        setActiveCampaign(campana);
      }
      notifyTabsDataChanged(['all']);
    } catch (e: any) {
      console.warn('Error al registrar campaña en el servidor:', e);
      dialogService.showError(`Error al registrar campaña: ${e.message}`);
      throw e;
    }
  };

  const handleUpdateCampaign = async (oldName: string, newName: string) => {
    const cleanNew = newName.trim();
    try {
      await ApiService.updateCampaign(oldName, cleanNew);
      const nextActive = activeCampaign === oldName ? cleanNew : activeCampaign;
      if (activeCampaign === oldName) {
        setActiveCampaign(cleanNew);
      }
      if (currentUser && currentUser.campanaActiva === oldName) {
        const updatedUser = { ...currentUser, campanaActiva: cleanNew };
        setCurrentUser(updatedUser);
        ApiService.setCurrentUser(updatedUser);
      }
      await loadAllData(false, { campana: nextActive });
      notifyTabsDataChanged(['all']);
      dialogService.showSuccess(
        `La campaña "${oldName}" ha sido renombrada a "${cleanNew}" en todos los registros y módulos del sistema.`,
        'Campaña Renombrada'
      );
    } catch (e: any) {
      console.warn('Error al actualizar campaña:', e);
      dialogService.showError(`Error al renombrar campaña: ${e.message}`);
    }
  };

  const handleDeleteCampaign = async (campana: string) => {
    try {
      const res = await ApiService.deleteCampaign(campana);

      // 1. Determinar la siguiente campaña activa válida
      const remainingCampaigns = campaigns.filter((c) => c !== campana);
      const nextActiveCampaign =
        res?.nuevaCampanaActiva ||
        remainingCampaigns[0] ||
        '2025-2026';

      // 2. Si la campaña eliminada era la activa en pantalla o ya no existe
      if (activeCampaign === campana || !remainingCampaigns.includes(activeCampaign)) {
        setActiveCampaign(nextActiveCampaign);
        if (currentUser) {
          const updatedUser = { ...currentUser, campanaActiva: nextActiveCampaign };
          setCurrentUser(updatedUser);
          ApiService.setCurrentUser(updatedUser);
        }
      }

      await loadAllData(false);
      notifyTabsDataChanged(['all']);
      dialogService.showSuccess(
        `La campaña ganadera "${campana}" ha sido eliminada correctamente.`,
        'Campaña Eliminada'
      );
    } catch (e: any) {
      console.warn('Error al eliminar campaña:', e);
      dialogService.showError(`Error al eliminar campaña: ${e.message}`);
    }
  };

  // Animal CRUD
  const handleUpdateCampaignSaneamientos = async (
    campana: string,
    dates: CampaignSaneamientoDates
  ): Promise<boolean> => {
    const prevDates = campaignSaneamientos[campana];
    const clearingS1 = Boolean(prevDates?.saneamiento1Fecha && !dates.saneamiento1Fecha);
    const clearingS2 = Boolean(prevDates?.saneamiento2Fecha && !dates.saneamiento2Fecha);

    const markedS1 = clearingS1
      ? animals.filter(
          (a) =>
            a.campana === campana &&
            a.tipo === 'BOVINO' &&
            !a.esPlazaVacante &&
            a.estadoPresencia !== 'PLAZA_VACANTE' &&
            Boolean(a.saneamiento1)
        ).length +
        stallions.filter(
          (s) => s.campana === campana && s.tipo === 'BOVINO' && Boolean(s.saneamiento1)
        ).length
      : 0;
    const markedS2 = clearingS2
      ? animals.filter(
          (a) =>
            a.campana === campana &&
            a.tipo === 'BOVINO' &&
            !a.esPlazaVacante &&
            a.estadoPresencia !== 'PLAZA_VACANTE' &&
            Boolean(a.saneamiento2)
        ).length +
        stallions.filter(
          (s) => s.campana === campana && s.tipo === 'BOVINO' && Boolean(s.saneamiento2)
        ).length
      : 0;

    let shouldClearMarked = false;
    if (markedS1 > 0 || markedS2 > 0) {
      const details: string[] = [];
      if (markedS1 > 0) details.push(`• 1º saneamiento: ${markedS1} registro(s) bovino(s) marcado(s)`);
      if (markedS2 > 0) details.push(`• 2º saneamiento: ${markedS2} registro(s) bovino(s) marcado(s)`);
      const confirmed = await dialogService.confirm({
        title: 'Eliminar fecha de saneamiento',
        message:
          `Al dejar en blanco la fecha en la campaña ${campana}, se desmarcarán automáticamente todos los bovinos y sementales bovinos afectados:\n\n` +
          `${details.join('\n')}\n\n` +
          `¿Desea continuar y desmarcar estos registros?`,
        isDestructive: true,
        confirmText: 'Eliminar fecha y desmarcar',
        cancelText: 'Cancelar',
      });
      if (!confirmed) return false;
      shouldClearMarked = true;
    }

    const applyLocalUpdate = (updated: {
      saneamiento1Fecha: string | null;
      saneamiento2Fecha: string | null;
    }) => {
      setCampaignSaneamientos((prev) => ({
        ...prev,
        [campana]: {
          saneamiento1Fecha: updated.saneamiento1Fecha,
          saneamiento2Fecha: updated.saneamiento2Fecha,
        },
      }));
      const cleared1 = Boolean(prevDates?.saneamiento1Fecha && !updated.saneamiento1Fecha);
      const cleared2 = Boolean(prevDates?.saneamiento2Fecha && !updated.saneamiento2Fecha);
      if (cleared1 || cleared2) {
        setAnimals((prev) =>
          prev.map((a) =>
            a.campana === campana && a.tipo === 'BOVINO'
              ? {
                  ...a,
                  saneamiento1: cleared1 ? false : a.saneamiento1,
                  saneamiento2: cleared2 ? false : a.saneamiento2,
                }
              : a
          )
        );
        setStallions((prev) =>
          prev.map((s) =>
            s.campana === campana && s.tipo === 'BOVINO'
              ? {
                  ...s,
                  saneamiento1: cleared1 ? false : s.saneamiento1,
                  saneamiento2: cleared2 ? false : s.saneamiento2,
                }
              : s
          )
        );
        setViewingAnimal((prev) =>
          prev && prev.campana === campana && prev.tipo === 'BOVINO'
            ? {
                ...prev,
                saneamiento1: cleared1 ? false : prev.saneamiento1,
                saneamiento2: cleared2 ? false : prev.saneamiento2,
              }
            : prev
        );
      }
      notifyTabsDataChanged(['all']);
    };

    try {
      const updated = await ApiService.updateCampaignSaneamientos(campana, dates, {
        clearMarked: shouldClearMarked,
      });
      applyLocalUpdate(updated);
      return true;
    } catch (e: any) {
      if (e?.status === 409 && !shouldClearMarked) {
        const confirmed = await dialogService.confirm({
          title: 'Eliminar fecha de saneamiento',
          message:
            `${e.message || 'Hay registros bovinos marcados en esta campaña.'}\n\n` +
            `¿Desea eliminar la fecha y desmarcar todos los registros afectados?`,
          isDestructive: true,
          confirmText: 'Eliminar fecha y desmarcar',
          cancelText: 'Cancelar',
        });
        if (!confirmed) return false;
        try {
          const updated = await ApiService.updateCampaignSaneamientos(campana, dates, {
            clearMarked: true,
          });
          applyLocalUpdate(updated);
          return true;
        } catch (retryErr: any) {
          dialogService.showError(
            retryErr.message || 'No se pudieron guardar las fechas de saneamiento.',
            'Error al Guardar'
          );
          throw retryErr;
        }
      }
      dialogService.showError(e.message || 'No se pudieron guardar las fechas de saneamiento.', 'Error al Guardar');
      throw e;
    }
  };

  const handleToggleAnimalSaneamiento = async (
    animalId: string,
    patch: { saneamiento1?: boolean; saneamiento2?: boolean }
  ) => {
    const previous = animals.find((a) => a.id === animalId);
    if (!previous) return;

    setAnimals((prev) =>
      prev.map((a) => (a.id === animalId ? { ...a, ...patch } : a))
    );
    if (viewingAnimal?.id === animalId) {
      setViewingAnimal((prev) => (prev ? { ...prev, ...patch } : prev));
    }

    try {
      const saved = await ApiService.updateAnimalSaneamiento(animalId, patch);
      setAnimals((prev) => prev.map((a) => (a.id === animalId ? saved : a)));
      if (viewingAnimal?.id === animalId) {
        setViewingAnimal(saved);
      }
      notifyTabsDataChanged(['animals']);
    } catch (e: any) {
      setAnimals((prev) =>
        prev.map((a) => (a.id === animalId ? previous : a))
      );
      if (viewingAnimal?.id === animalId) {
        setViewingAnimal(previous);
      }
      dialogService.showError(e.message || 'No se pudo actualizar el saneamiento del animal.', 'Error');
    }
  };

  const handleToggleStallionSaneamiento = async (
    stallionId: string,
    patch: { saneamiento1?: boolean; saneamiento2?: boolean }
  ) => {
    const previous = stallions.find((s) => s.id === stallionId);
    if (!previous) return;

    setStallions((prev) =>
      prev.map((s) => (s.id === stallionId ? { ...s, ...patch } : s))
    );

    try {
      const saved = await ApiService.updateStallionSaneamiento(stallionId, patch);
      setStallions((prev) => prev.map((s) => (s.id === stallionId ? saved : s)));
      notifyTabsDataChanged(['stallions']);
    } catch (e: any) {
      setStallions((prev) =>
        prev.map((s) => (s.id === stallionId ? previous : s))
      );
      dialogService.showError(e.message || 'No se pudo actualizar el saneamiento del semental.', 'Error');
    }
  };

  const handleAddAnimalClick = () => {
    setEditingAnimal(null);
    setAnimalModalPrefill(null);
    setAnimalModalInitialTab('DATOS');
    setIsAnimalModalOpen(true);
  };

  const handleEditAnimalClick = (animal: Animal) => {
    setEditingAnimal(animal);
    setAnimalModalPrefill(null);
    setAnimalModalInitialTab('DATOS');
    setIsAnimalModalOpen(true);
  };

  const handleViewAnimalClick = (animal: Animal) => {
    setViewingAnimal(animal);
    setIsDetailModalOpen(true);
  };

  const handleDeleteAnimal = async (animal: Animal) => {
    try {
      await ApiService.deleteAnimal(animal.id);
      setAnimals((prev) => prev.filter((a) => a.id !== animal.id));
      notifyTabsDataChanged(['animals']);
      dialogService.showSuccess(
        animal.esPlazaVacante
          ? `La plaza vacante ${animal.plazaNumero} ha sido retirada del censo municipal.`
          : `El animal "${animal.nombreAnimal || animal.identificacion1 || animal.plazaNumero}" ha sido eliminado correctamente del censo municipal.`,
        animal.esPlazaVacante ? 'Plaza Eliminada' : 'Animal Eliminado'
      );
    } catch (e: any) {
      dialogService.showError(`Error al eliminar en la base de datos municipal: ${e.message}`);
    }
  };

  const handleSaveAnimal = async (animal: Animal, replacePlazaId?: string) => {
    try {
      const saved = await ApiService.upsertAnimal(animal, replacePlazaId);
      setIsAnimalModalOpen(false);
      setAnimalModalPrefill(null);

      const updatedList = await ApiService.getAnimals(getCampaignFilterForRefresh());
      setAnimals(updatedList);
      notifyTabsDataChanged(['animals']);

      if (viewingAnimal?.id === saved.id) {
        setViewingAnimal(saved);
      }
    } catch (e: any) {
      dialogService.showError(`Error al guardar en la base de datos municipal: ${e.message}`);
    }
  };

  // Movement handlers
  const handleRegisterMovementClick = (animal: Animal) => {
    setMovementTargetStallion(null);
    setMovementTargetAnimal(animal);
    setIsMovementModalOpen(true);
  };

  const handleRegisterStallionMovementClick = (stallion: Stallion) => {
    setMovementTargetAnimal(null);
    setMovementTargetStallion(stallion);
    setIsMovementModalOpen(true);
  };

  const handleSaveMovement = async (movement: Movement) => {
    try {
      await ApiService.registerMovement(movement);
      const b = await ApiService.getBootstrap({
        campana: getCampaignFilterForRefresh(),
        scope: getBootstrapScopeForRefresh(),
      });
      setAnimals(b.animals);
      setStallions(b.stallions);
      setMovements(b.movements);
      notifyTabsDataChanged(['animals', 'stallions', 'movements']);
      if (editingAnimal) {
        const refreshed = b.animals.find((a) => a.id === editingAnimal.id);
        if (refreshed) setEditingAnimal(refreshed);
      }
    } catch (e: any) {
      dialogService.showError(`Error al registrar movimiento en la base de datos municipal: ${e.message}`);
    }
  };

  const handleUpdateMovement = async (movement: Movement) => {
    try {
      await ApiService.updateMovement(movement);
      const b = await ApiService.getBootstrap({
        campana: getCampaignFilterForRefresh(),
        scope: getBootstrapScopeForRefresh(),
      });
      setAnimals(b.animals);
      setStallions(b.stallions);
      setMovements(b.movements);
      notifyTabsDataChanged(['animals', 'stallions', 'movements']);
      if (editingAnimal) {
        const refreshed = b.animals.find((a) => a.id === editingAnimal.id);
        if (refreshed) setEditingAnimal(refreshed);
      }
      dialogService.showSuccess('El último movimiento se ha actualizado correctamente.', 'Movimiento Actualizado');
    } catch (e: any) {
      dialogService.showError(e.message || 'No se pudo actualizar el movimiento.', 'Error al Actualizar');
      throw e;
    }
  };

  const handleDeleteMovement = async (movementId: string) => {
    try {
      await ApiService.deleteMovement(movementId);
      const b = await ApiService.getBootstrap({
        campana: getCampaignFilterForRefresh(),
        scope: getBootstrapScopeForRefresh(),
      });
      setAnimals(b.animals);
      setStallions(b.stallions);
      setMovements(b.movements);
      notifyTabsDataChanged(['animals', 'stallions', 'movements']);
      if (editingAnimal) {
        const refreshed = b.animals.find((a) => a.id === editingAnimal.id);
        if (refreshed) setEditingAnimal(refreshed);
      }
      dialogService.showSuccess(
        'El último movimiento ha sido eliminado y el estado se ha revertido.',
        'Movimiento Eliminado'
      );
    } catch (e: any) {
      dialogService.showError(e.message || 'No se pudo eliminar el movimiento.', 'Error al Eliminar');
      throw e;
    }
  };

  const handleOpenAssignPlaza = (vacantPlaza: Animal) => {
    setAssigningVacantPlaza(vacantPlaza);
  };

  const handleConfirmReentry = async (
    vacantPlazaId: string,
    animalId: string,
    fecha: string,
    numeroGuia?: string,
    observaciones?: string
  ) => {
    try {
      const vacant = animals.find((a) => a.id === vacantPlazaId);
      const target = animals.find((a) => a.id === animalId);
      if (!vacant || !target) return;

      const isSameAnimalReentry = vacantPlazaId === animalId;
      if (!isSameAnimalReentry) {
        const updatedAnimal: Animal = {
          ...target,
          plazaNumero: vacant.plazaNumero,
          campana: vacant.campana,
          propietario: vacant.propietario,
          estadoPresencia: 'DENTRO',
          fechaEntradaMarisma: fecha,
          esPlazaVacante: false,
          actualizadoEn: new Date().toISOString(),
        };
        await ApiService.upsertAnimal(updatedAnimal, vacantPlazaId);
      }

      await ApiService.registerMovement({
        id: `mov-${Date.now()}`,
        animalId: target.id,
        campana: vacant.campana || activeCampaign,
        identificacion1: target.identificacion1 || '',
        tipoAnimal: target.tipo,
        plazaNumero: vacant.plazaNumero,
        nombreAnimal: target.tipo === 'BOVINO' ? '' : target.nombreAnimal,
        propietario: vacant.propietario || target.propietario,
        tipoMovimiento: 'ENTRADA',
        fecha,
        motivo: 'ADJUDICACION',
        numeroGuia,
        guardaResponsable: currentUser?.nombreCompleto || 'Guarda de Marisma',
        observaciones: `${
          isSameAnimalReentry
            ? `Reingreso del mismo animal en plaza ${vacant.plazaNumero}.`
            : `Reocupación de plaza ${vacant.plazaNumero} con animal del censo.`
        }${observaciones ? ' ' + observaciones : ''}`,
      });

      const b = await ApiService.getBootstrap({
        campana: getCampaignFilterForRefresh(),
        scope: getBootstrapScopeForRefresh(),
      });
      setAnimals(b.animals);
      setMovements(b.movements);
      notifyTabsDataChanged(['animals', 'movements']);
    } catch (e: any) {
      console.warn('Error al reocupar plaza en backend:', e);
      dialogService.showError(e.message || 'No se pudo completar la reocupación de la plaza.', 'Error');
    }
  };

  const handleConfirmRestoreAnimal = async (
    updatedAnimal: Animal,
    newMovement: Movement,
    vacantPlazaIdToRemove?: string
  ) => {
    setRestoringAnimalData(null);
    try {
      if (vacantPlazaIdToRemove) {
        await ApiService.deleteAnimal(vacantPlazaIdToRemove);
      }
      await ApiService.upsertAnimal(updatedAnimal);
      await ApiService.registerMovement(newMovement);
      const b = await ApiService.getBootstrap({
        campana: getCampaignFilterForRefresh(),
        scope: getBootstrapScopeForRefresh(),
      });
      setAnimals(b.animals);
      setMovements(b.movements);
      notifyTabsDataChanged(['animals', 'movements']);
    } catch (e) {
      console.warn('Error al restaurar animal en backend:', e);
    }
  };

  const handleSwapPlazas = async (
    animalAId: string,
    animalBId: string,
    motivo?: string
  ) => {
    try {
      const res = await ApiService.swapPlazas(
        animalAId,
        animalBId,
        motivo,
        currentUser?.nombreCompleto || 'Gestión Municipal'
      );
      if (res.success) {
        const updatedList = await ApiService.getAnimals();
        setAnimals(updatedList);
        notifyTabsDataChanged(['animals']);
      }
    } catch (e) {
      console.warn('Error al permutar plazas en el servidor:', e);
    }
  };

  const handleReservePlazas = async (payload: {
    campana: string;
    tipo: AnimalType;
    propietario: string;
    prefix: 'HI' | 'HIN';
    startNumber: number;
    count: number;
  }) => {
    try {
      const res = await ApiService.reservePlazas(payload);
      setIsAnimalModalOpen(false);
      setAnimalModalPrefill(null);
      const updatedList = await ApiService.getAnimals(getCampaignFilterForRefresh());
      setAnimals(updatedList);
      notifyTabsDataChanged(['animals']);
      const codes = res.reserved.map((a) => a.plazaNumero).join(', ');
      dialogService.showSuccess(
        `Se ${res.reserved.length === 1 ? 'ha reservado la plaza' : 'han reservado las plazas'} ${codes} como Libre a nombre de ${payload.propietario}.`,
        'Plazas Reservadas'
      );
    } catch (e: any) {
      dialogService.showError(
        e.message || 'No se pudieron reservar las plazas en la base de datos municipal.',
        'Error al Reservar Plazas'
      );
      throw e;
    }
  };

  const handleReorderPlazas = async (payload: ReorderPlazasPayload) => {
    try {
      const res = await ApiService.reorderPlazas({
        mode: payload.mode,
        campana: payload.campana,
        tipo: payload.tipo,
        prefix: payload.prefix,
        targetNumber: payload.targetNumber,
        propietario: payload.propietario,
        reserveSlot: payload.reserveSlot,
        stopAtNumber: payload.stopAtNumber,
      });
      const updatedList = await ApiService.getAnimals(getCampaignFilterForRefresh());
      setAnimals(updatedList);
      notifyTabsDataChanged(['animals']);

      if (payload.mode === 'OPEN' && payload.openCreateAfter) {
        setEditingAnimal(null);
        setAnimalModalInitialTab('DATOS');
        setAnimalModalPrefill({
          plazaNumero: res.targetPlaza,
          propietario: payload.propietario || '',
          tipo: payload.tipo,
          campana: payload.campana,
        });
        setIsAnimalModalOpen(true);
        return;
      }

      dialogService.showSuccess(
        payload.mode === 'OPEN'
          ? `Se ha abierto hueco en ${res.targetPlaza} (desplazadas ${res.shiftedCount} plazas correlativamente).`
          : `Se ha cerrado el hueco ${res.targetPlaza} (reordenadas ${res.shiftedCount} plazas hacia atrás).`,
        'Plazas Reordenadas'
      );
    } catch (e: any) {
      dialogService.showError(
        e.message || 'No se pudieron reordenar las plazas en el servidor.',
        'Error al Reordenar Plazas'
      );
      throw e;
    }
  };

  const handleOpenCreateNewForPlaza = (vacantPlaza: Animal) => {
    setEditingAnimal(null);
    setAnimalModalInitialTab('DATOS');
    setAnimalModalPrefill({
      plazaNumero: vacantPlaza.plazaNumero,
      propietario: vacantPlaza.propietario,
      tipo: vacantPlaza.tipo,
      campana: vacantPlaza.campana || activeCampaign,
      replaceAnimalId: vacantPlaza.id,
    });
    setIsAnimalModalOpen(true);
  };

  // Owner CRUD — Supabase como única fuente de verdad
  const handleQuickCreateOwner = async (owner: Owner): Promise<Owner> => {
    const saved = await ApiService.upsertOwner(owner);
    setOwners((prev) => [...prev.filter((o) => o.id !== saved.id), saved]);
    notifyTabsDataChanged(['owners']);
    return saved;
  };

  const handleSaveOwner = async (owner: Owner) => {
    try {
      await ApiService.upsertOwner(owner);
      // Recargar propietarios, animales, sementales y movimientos por actualización en cascada
      const campFilter = getCampaignFilterForRefresh();
      const [updatedOwners, updatedAnimals, updatedStallions, updatedMovements] = await Promise.all([
        ApiService.getOwners(campFilter),
        ApiService.getAnimals(campFilter),
        ApiService.getStallions(campFilter),
        ApiService.getMovements(campFilter),
      ]);
      setOwners(updatedOwners);
      setAnimals(updatedAnimals);
      setStallions(updatedStallions);
      setMovements(updatedMovements);
      notifyTabsDataChanged(['owners', 'animals', 'stallions', 'movements']);
    } catch (e: any) {
      console.warn('Error al guardar propietario en backend:', e);
      try { setOwners(await ApiService.getOwners(getCampaignFilterForRefresh())); } catch {}
      throw e;
    }
  };

  const handleDeleteOwner = async (ownerId: string, reassignAnimalesTo?: string) => {
    try {
      await ApiService.deleteOwner(ownerId, reassignAnimalesTo);
      // Recargar propietarios, animales y sementales tras la reasignación
      const campFilter = getCampaignFilterForRefresh();
      const [updatedOwners, updatedAnimals, updatedStallions] = await Promise.all([
        ApiService.getOwners(campFilter),
        ApiService.getAnimals(campFilter),
        ApiService.getStallions(campFilter),
      ]);
      setOwners(updatedOwners);
      setAnimals(updatedAnimals);
      setStallions(updatedStallions);
      notifyTabsDataChanged(['owners', 'animals', 'stallions']);
    } catch (e: any) {
      console.warn('Error al eliminar propietario en backend:', e);
      try { setOwners(await ApiService.getOwners(getCampaignFilterForRefresh())); } catch {}
      throw e;
    }
  };

  // Association CRUD — SQLite como única fuente de verdad
  const handleSaveAssociation = async (asoc: Association, isUpdate = false) => {
    try {
      if (isUpdate) {
        await ApiService.updateAssociation(asoc.id, asoc);
      } else {
        await ApiService.createAssociation(asoc);
      }
      // Recargar asociaciones y propietarios (por si se actualizaron en cascada)
      const [updatedAsocs, updatedOwners] = await Promise.all([
        ApiService.getAssociations(),
        ApiService.getOwners(getCampaignFilterForRefresh()),
      ]);
      setAssociations(updatedAsocs);
      setOwners(updatedOwners);
      notifyTabsDataChanged(['associations', 'owners']);
    } catch (e: any) {
      console.warn('Error al guardar asociación en backend:', e);
      dialogService.showError(`Error al guardar asociación: ${e.message}`);
      try {
        setAssociations(await ApiService.getAssociations());
      } catch {}
      throw e;
    }
  };

  const handleDeleteAssociation = async (associationId: string, reassignTo?: string) => {
    try {
      const asocToDelete = associations.find((a) => a.id === associationId);
      await ApiService.deleteAssociation(associationId, reassignTo);
      // Recargar asociaciones y propietarios tras la reasignación
      const [updatedAsocs, updatedOwners] = await Promise.all([
        ApiService.getAssociations(),
        ApiService.getOwners(getCampaignFilterForRefresh()),
      ]);
      setAssociations(updatedAsocs);
      setOwners(updatedOwners);
      notifyTabsDataChanged(['associations', 'owners']);
      dialogService.showSuccess(
        `La asociación "${asocToDelete?.nombre || 'seleccionada'}" ha sido eliminada correctamente.`,
        'Asociación Eliminada'
      );
    } catch (e: any) {
      console.warn('Error al eliminar asociación en backend:', e);
      dialogService.showError(`Error al eliminar asociación: ${e.message}`);
      try {
        setAssociations(await ApiService.getAssociations());
      } catch {}
      throw e;
    }
  };

  // Stallion CRUD — SQLite como única fuente de verdad
  const handleSaveStallion = async (stallion: Stallion) => {
    setStallions((prev) => {
      const idx = prev.findIndex((s) => s.id === stallion.id);
      if (idx >= 0) { const next = [...prev]; next[idx] = stallion; return next; }
      return [...prev, stallion];
    });
    try {
      await ApiService.upsertStallion(stallion);
      const updated = await ApiService.getStallions(getCampaignFilterForRefresh());
      setStallions(updated);
      notifyTabsDataChanged(['stallions']);
    } catch (e) {
      console.warn('Error al guardar semental en backend:', e);
      try { setStallions(await ApiService.getStallions(getCampaignFilterForRefresh())); } catch {}
    }
  };

  const handleDeleteStallion = async (id: string) => {
    const stallionToDelete = stallions.find((s) => s.id === id);
    setStallions((prev) => prev.filter((s) => s.id !== id));
    try {
      await ApiService.deleteStallion(id);
      notifyTabsDataChanged(['stallions']);
      dialogService.showSuccess(
        `El semental "${stallionToDelete?.nombre || 'seleccionado'}" ha sido eliminado correctamente del registro.`,
        'Semental Eliminado'
      );
    } catch (e) {
      console.warn('Error al eliminar semental en backend:', e);
      try { setStallions(await ApiService.getStallions(getCampaignFilterForRefresh())); } catch {}
      dialogService.showError('No se pudo eliminar el semental en el servidor municipal.', 'Error al Eliminar');
    }
  };

  // Users & Auth — SQLite como única fuente de verdad
  const handleSaveUser = async (user: User & { password?: string }) => {
    try {
      await ApiService.saveUser(user);
      const updated = await ApiService.getUsers();
      setUsers(updated);
    } catch (e: any) {
      console.error('Error al guardar usuario en backend:', e);
      dialogService.showError(`Error al guardar usuario: ${e.message}`);
      try { setUsers(await ApiService.getUsers()); } catch {}
      throw e;
    }
  };

  const handleDeleteUser = async (userId: string) => {
    if (users.length <= 1) {
      dialogService.showWarning('No es posible eliminar el único usuario del sistema. Debe existir al menos una cuenta registrada.');
      return;
    }

    const userToDelete = users.find((u) => u.id === userId);
    const isCurrent = currentUser?.id === userId;
    setUsers((prev) => prev.filter((u) => u.id !== userId));

    try {
      await ApiService.deleteUser(userId);
      if (isCurrent) {
        dialogService.showSuccess(
          'Tu cuenta ha sido eliminada correctamente. La sesión se cerrará ahora.',
          'Usuario Eliminado'
        );
        await handleLogout();
        return;
      }
      dialogService.showSuccess(
        `El usuario "${userToDelete?.nombreCompleto || userToDelete?.username || 'seleccionado'}" ha sido eliminado del sistema.`,
        'Usuario Eliminado'
      );
    } catch (e) {
      console.warn('Error al eliminar usuario en backend:', e);
      try { setUsers(await ApiService.getUsers()); } catch {}
      dialogService.showError('No se pudo eliminar el usuario en el servidor municipal.', 'Error al Eliminar');
    }
  };

  const handleLogin = (user: User) => {
    setCurrentUser(user);
    ApiService.setCurrentUser(user);
    setIsLoginModalOpen(false);
    // Establecer la campaña activa guardada para este usuario
    if (user.campanaActiva) {
      setActiveCampaign(user.campanaActiva);
    }
    // Si el usuario que inicia sesión es de solo lectura (CONSULTA), nos aseguramos de que no mantenga subsecciones de administración
    if (user.rol !== 'ADMINISTRADOR') {
      if (currentTab === 'PIGGAN') {
        setCurrentTab('EQUINO');
        setEquinoSubView('TABLA');
        updateBrowserUrl({ tab: 'EQUINO', subView: 'TABLA' }, true);
      }
      setSettingsSection('ESTADISTICAS');
    }
  };

  const handleLogout = async () => {
    setIsLoginModalOpen(false);
    try {
      await ApiService.logout();
    } catch {}
    setCurrentUser(null);
    isAuthenticatedRef.current = false;
    allCampaignsLoadedRef.current = false;
    loadingAllRef.current = null;
    setCurrentTab('EQUINO');
    setEquinoSubView('TABLA');
    updateBrowserUrl({ tab: 'EQUINO', subView: 'TABLA' }, true);
    try {
      localStorage.removeItem('marisma_auth_token');
      localStorage.removeItem('marisma_hinojos_current_user_v1');
      localStorage.removeItem('marisma_active_tab');
      localStorage.removeItem('marisma_settings_section');
      sessionStorage.clear();
    } catch {}
    notifyTabsDataChanged(['auth_logout']);
  };

  // Export for current table (ODS oficial para EQUINO y BOVINO)
  const handleExportTableCSV = async (tipo: AnimalType) => {
    if (tipo === 'EQUINO') {
      try {
        await ApiService.exportEquinosODS(activeCampaign);
      } catch (err) {
        console.error('Error generando libro ODS de equinos, recurriendo a CSV:', err);
        const list = animals.filter((a) => a.tipo === tipo && a.campana === activeCampaign);
        exportAnimalsToExcelCSV(list, tipo, activeCampaign);
      }
    } else {
      try {
        await ApiService.exportBovinosODS(activeCampaign);
      } catch (err) {
        console.error('Error generando libro ODS de bovinos, recurriendo a CSV:', err);
        const list = animals.filter((a) => a.tipo === tipo && a.campana === activeCampaign);
        exportAnimalsToExcelCSV(list, tipo, activeCampaign);
      }
    }
  };

  useEffect(() => {
    if (currentUser && currentUser.rol !== 'ADMINISTRADOR' && currentTab === 'PIGGAN') {
      setCurrentTab('EQUINO');
      setEquinoSubView('TABLA');
      updateBrowserUrl({ tab: 'EQUINO', subView: 'TABLA' }, true);
    }
  }, [currentUser, currentTab]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#0b5333] text-white p-6 select-none">
        <HinojosLogo className="w-16 h-20 mb-4 animate-pulse" />
        <h1 className="text-xl font-bold tracking-tight mb-1 text-center">Ayuntamiento de Hinojos</h1>
        <p className="text-xs text-emerald-200 mb-6 font-medium uppercase tracking-wider text-center">
          Control Ganadero · Marisma de Hinojos (Doñana)
        </p>
        <div className="flex items-center gap-3 bg-emerald-900/80 border border-emerald-700/60 px-5 py-3 rounded-xl shadow-lg backdrop-blur-xs">
          <Loader2 className="w-5 h-5 text-emerald-300 animate-spin flex-shrink-0" />
          <span className="text-sm font-medium text-emerald-100">
            Conectando con la base de datos municipal...
          </span>
        </div>
      </div>
    );
  }

  // Si no hay sesión autenticada, pantalla de Login oficial obligatoria
  if (!currentUser) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#0b5333] text-white p-4">
        <LoginModal
          isOpen={true}
          isMandatory={true}
          onLoginSuccess={(user) => {
            allCampaignsLoadedRef.current = false;
            isAuthenticatedRef.current = true;
            handleLogin(user);
            loadAllData(false, { campana: user.campanaActiva, scope: 'active' });
            notifyTabsDataChanged(['auth_changed']);
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#f0f4f2] text-gray-900 font-sans antialiased">
      {/* Skip link para navegación rápida por teclado */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:bg-emerald-900 focus:text-white focus:rounded-lg focus:shadow-lg focus:font-bold focus:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-300"
      >
        Saltar al contenido principal
      </a>

      {/* Top Municipal Navigation Bar */}
      <Header
        currentTab={currentTab}
        onSelectTab={handleSelectTab}
        currentUser={currentUser}
        onLogout={handleLogout}
      />

      {/* Banner de Estado del Servidor (maneja reactivación tras suspensión en hosting gratuito) */}
      <ServerStatusBanner />

      {/* Main Content Body */}
      <main
        id="main-content"
        tabIndex={-1}
        className={`flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8 print:p-0 print:max-w-none focus:outline-none ${isDetailModalOpen ? 'print:hidden' : ''}`}
      >
        <Suspense fallback={<TabLoadingFallback />}>
        {/* TAB: EQUINO */}
        {currentTab === 'EQUINO' && (
          <>
            {equinoSubView === 'TABLA' ? (
              <AnimalTable
                tipo="EQUINO"
                animals={animals}
                owners={owners}
                movements={movements}
                campaigns={campaigns}
                activeCampaign={activeCampaign}
                currentUser={currentUser}
                onChangeCampaign={handleChangeCampaign}
                onAddAnimal={handleAddAnimalClick}
                onEditAnimal={handleEditAnimalClick}
                onViewAnimal={handleViewAnimalClick}
                onDeleteAnimal={handleDeleteAnimal}
                onRegisterMovement={handleRegisterMovementClick}
                onAssignPlaza={handleOpenAssignPlaza}
                onExportCSV={() => handleExportTableCSV('EQUINO')}
                onOpenStallions={() => {
                  setStallionsInitialType('EQUINO');
                  setEquinoSubView('SEMENTALES');
                  updateBrowserUrl({ tab: 'EQUINO', subView: 'SEMENTALES' });
                }}
                onOpenBatchDocument={() =>
                  setBatchDocConfig({
                    isOpen: true,
                    defaultEspecieFilter: 'EQUINO',
                  })
                }
                onSwapPlazas={handleSwapPlazas}
                onReorderPlazas={handleReorderPlazas}
              />
            ) : (
              <StallionsView
                stallions={stallions.filter((s) => s.campana === activeCampaign)}
                allStallions={stallions}
                animals={animals}
                movements={movements}
                owners={owners}
                activeCampaign={activeCampaign}
                currentUser={currentUser}
                initialType={stallionsInitialType}
                backLabel="← Volver al Listado de Equinos"
                saneamientoDates={campaignSaneamientos[activeCampaign]}
                onUpdateCampaignSaneamientos={handleUpdateCampaignSaneamientos}
                onToggleStallionSaneamiento={handleToggleStallionSaneamiento}
                onSaveStallion={handleSaveStallion}
                onDeleteStallion={handleDeleteStallion}
                onRegisterMovement={handleRegisterStallionMovementClick}
                onUpdateMovement={handleUpdateMovement}
                onDeleteMovement={handleDeleteMovement}
                onLinkDocumentToOthers={(doc, ownerName, stallionId) =>
                  setBatchDocConfig({
                    isOpen: true,
                    defaultEspecieFilter: 'TODOS',
                    initialOwnerName: ownerName,
                    existingDoc: doc,
                    sourceEntityId: stallionId,
                  })
                }
                focusedStallionId={focusedStallionId}
                onClearFocusedStallion={() => setFocusedStallionId(null)}
                onBack={() => {
                  setEquinoSubView('TABLA');
                  updateBrowserUrl({ tab: 'EQUINO', subView: 'TABLA' });
                }}
              />
            )}
          </>
        )}

        {/* TAB: BOVINO */}
        {currentTab === 'BOVINO' && (
          <>
            {bovinoSubView === 'TABLA' ? (
              <AnimalTable
                tipo="BOVINO"
                animals={animals}
                owners={owners}
                movements={movements}
                campaigns={campaigns}
                activeCampaign={activeCampaign}
                currentUser={currentUser}
                onChangeCampaign={handleChangeCampaign}
                onAddAnimal={handleAddAnimalClick}
                onEditAnimal={handleEditAnimalClick}
                onViewAnimal={handleViewAnimalClick}
                onDeleteAnimal={handleDeleteAnimal}
                onRegisterMovement={handleRegisterMovementClick}
                onAssignPlaza={handleOpenAssignPlaza}
                onExportCSV={() => handleExportTableCSV('BOVINO')}
                onOpenStallions={() => {
                  setStallionsInitialType('BOVINO');
                  setBovinoSubView('SEMENTALES');
                  updateBrowserUrl({ tab: 'BOVINO', subView: 'SEMENTALES' });
                }}
                onOpenBatchDocument={() =>
                  setBatchDocConfig({
                    isOpen: true,
                    defaultEspecieFilter: 'BOVINO',
                  })
                }
                onSwapPlazas={handleSwapPlazas}
                onReorderPlazas={handleReorderPlazas}
                saneamientoDates={campaignSaneamientos[activeCampaign]}
                onUpdateCampaignSaneamientos={handleUpdateCampaignSaneamientos}
                onToggleAnimalSaneamiento={handleToggleAnimalSaneamiento}
              />
            ) : (
              <StallionsView
                stallions={stallions.filter((s) => s.campana === activeCampaign)}
                allStallions={stallions}
                animals={animals}
                movements={movements}
                owners={owners}
                activeCampaign={activeCampaign}
                currentUser={currentUser}
                initialType={stallionsInitialType}
                backLabel="← Volver al Listado de Bovinos"
                saneamientoDates={campaignSaneamientos[activeCampaign]}
                onUpdateCampaignSaneamientos={handleUpdateCampaignSaneamientos}
                onToggleStallionSaneamiento={handleToggleStallionSaneamiento}
                onSaveStallion={handleSaveStallion}
                onDeleteStallion={handleDeleteStallion}
                onRegisterMovement={handleRegisterStallionMovementClick}
                onUpdateMovement={handleUpdateMovement}
                onDeleteMovement={handleDeleteMovement}
                onLinkDocumentToOthers={(doc, ownerName, stallionId) =>
                  setBatchDocConfig({
                    isOpen: true,
                    defaultEspecieFilter: 'TODOS',
                    initialOwnerName: ownerName,
                    existingDoc: doc,
                    sourceEntityId: stallionId,
                  })
                }
                focusedStallionId={focusedStallionId}
                onClearFocusedStallion={() => setFocusedStallionId(null)}
                onBack={() => {
                  setBovinoSubView('TABLA');
                  updateBrowserUrl({ tab: 'BOVINO', subView: 'TABLA' });
                }}
              />
            )}
          </>
        )}

        {/* TAB: PROPIETARIOS */}
        {currentTab === 'PROPIETARIOS' && (
          <OwnersView
            owners={owners}
            associations={associations}
            animals={animals}
            activeCampaign={activeCampaign}
            currentUser={currentUser}
            onSaveOwner={handleSaveOwner}
            onDeleteOwner={handleDeleteOwner}
            onSaveAssociation={handleSaveAssociation}
            onDeleteAssociation={handleDeleteAssociation}
            onViewAnimal={handleViewAnimalClick}
          />
        )}

        {/* TAB: ENTRADAS */}
        {currentTab === 'ENTRADAS' && (
          <EntradasView
            activeCampaign={activeCampaign}
            currentUser={currentUser!}
            animals={animals.filter((a) => a.campana === activeCampaign && !a.esPlazaVacante)}
            owners={owners.filter((o) => o.campana === activeCampaign)}
            onOpenAnimalDetail={handleViewAnimalClick}
            onAnimalsUpdated={async () => {
              try {
                const updated = await ApiService.getAnimals(getCampaignFilterForRefresh());
                setAnimals(updated);
                notifyTabsDataChanged(['animals']);
              } catch {}
            }}
          />
        )}

        {/* TAB: PIGGAN */}
        {currentTab === 'PIGGAN' && currentUser.rol === 'ADMINISTRADOR' && (
          <PigganView
            animals={animals}
            owners={owners}
            stallions={stallions}
            associations={associations}
            campaigns={campaigns}
            activeCampaign={activeCampaign}
            activeTab={pigganTab}
            onTabChange={handleSelectPigganTab}
            activeSubTab={pigganSubTab}
            onSubTabChange={handleSelectPigganSubTab}
          />
        )}

        {/* TAB: HISTÓRICO */}
        {currentTab === 'HISTORICO' && (
          <HistoryMovementsView
            movements={movements}
            animals={animals}
            stallions={stallions}
            campaigns={campaigns}
            currentUser={currentUser}
            onOpenMovementModal={() => {
              const activeList = animals.filter(
                (a) => a.campana === activeCampaign && !a.esPlazaVacante
              );
              setMovementTargetStallion(null);
              setMovementTargetAnimal(activeList[0] || null);
              setIsMovementModalOpen(true);
            }}
            onRestoreAnimal={(animal, movement) => {
              setRestoringAnimalData({ animal, movement });
            }}
            onViewAnimal={(animal) => {
              if (currentUser?.rol === 'ADMINISTRADOR') {
                setEditingAnimal(animal);
                setAnimalModalInitialTab('DATOS');
                setIsAnimalModalOpen(true);
              } else {
                handleViewAnimalClick(animal);
              }
            }}
            onViewStallion={(stallion) => {
              setStallionsInitialType(stallion.tipo);
              setFocusedStallionId(stallion.id);
              if (stallion.tipo === 'BOVINO') {
                setCurrentTab('BOVINO');
                setBovinoSubView('SEMENTALES');
                updateBrowserUrl({ tab: 'BOVINO', subView: 'SEMENTALES' });
              } else {
                setCurrentTab('EQUINO');
                setEquinoSubView('SEMENTALES');
                updateBrowserUrl({ tab: 'EQUINO', subView: 'SEMENTALES' });
              }
            }}
          />
        )}

        {/* TAB: AJUSTES */}
        {currentTab === 'AJUSTES' && (
          isNewCampaignWizardOpen ? (
            <CampaignMigrationWizard
              campaigns={campaigns}
              activeCampaign={activeCampaign}
              animals={animals}
              owners={owners}
              stallions={stallions}
              associations={associations}
              initialNewName={wizardInitialCampaignName}
              onClose={() => {
                setIsNewCampaignWizardOpen(false);
                setWizardInitialCampaignName('');
              }}
              onConfirm={async (params) => {
                await handleAddCampaign(
                  params.nombre,
                  params.cloneFromCampaign,
                  params.selectedOwners,
                  params.selectedAnimals,
                  params.setActiveImmediately,
                  params.selectedStallions
                );
                setIsNewCampaignWizardOpen(false);
                setWizardInitialCampaignName('');
              }}
            />
          ) : (
            <SettingsView
              campaigns={campaigns}
              campaignSaneamientos={campaignSaneamientos}
              onUpdateCampaignSaneamientos={handleUpdateCampaignSaneamientos}
              activeCampaign={activeCampaign}
              activeSection={settingsSection}
              onSelectSection={handleSelectSettingsSection}
              onAddCampaign={handleAddCampaign}
              onUpdateCampaign={handleUpdateCampaign}
              onDeleteCampaign={handleDeleteCampaign}
              onSetActiveCampaign={handleChangeCampaign}
              onReloadAllData={loadAllData}
              animals={animals}
              owners={owners}
              associations={associations}
              stallions={stallions}
              movements={movements}
              users={users}
              currentUser={currentUser}
              onSaveUser={handleSaveUser}
              onDeleteUser={handleDeleteUser}
              onOpenNewCampaignWizard={(initialName) => {
                setWizardInitialCampaignName(initialName || '');
                setIsNewCampaignWizardOpen(true);
              }}
            />
          )
        )}
        </Suspense>
      </main>

      {/* Modals (cargados bajo demanda con Suspense) */}
      <Suspense fallback={<ModalLoadingFallback />}>
      {/* 1. Animal Create/Edit Modal */}
      {isAnimalModalOpen && (
        <AnimalModal
          isOpen={isAnimalModalOpen}
          onClose={() => {
            setIsAnimalModalOpen(false);
            setAnimalModalPrefill(null);
          }}
          onSave={handleSaveAnimal}
          onReservePlazas={handleReservePlazas}
          initialAnimal={editingAnimal}
          plazaPrefill={animalModalPrefill}
          existingAnimals={animals}
          defaultTipo={currentTab === 'BOVINO' ? 'BOVINO' : 'EQUINO'}
          defaultCampana={activeCampaign}
          campaignSaneamientos={campaignSaneamientos}
          owners={owners}
          associations={associations}
          currentUser={currentUser!}
          movements={movements}
          initialTab={animalModalInitialTab}
          onQuickCreateOwner={handleQuickCreateOwner}
          onRegisterMovement={handleRegisterMovementClick}
          onReoccupyPlaza={(a) => {
            setIsAnimalModalOpen(false);
            setAnimalModalPrefill(null);
            setAssigningVacantPlaza(a);
          }}
          onUpdateMovement={handleUpdateMovement}
          onDeleteMovement={handleDeleteMovement}
          onLinkDocumentToOthers={(doc, ownerName, animalId) =>
            setBatchDocConfig({
              isOpen: true,
              defaultEspecieFilter: 'TODOS',
              initialOwnerName: ownerName,
              existingDoc: doc,
              sourceEntityId: animalId,
            })
          }
        />
      )}

      {/* 2. Animal Detail & Print Modal */}
      {isDetailModalOpen && viewingAnimal && (
        <AnimalDetailModal
          isOpen={isDetailModalOpen}
          animal={viewingAnimal}
          allAnimals={animals}
          saneamientoDates={campaignSaneamientos[viewingAnimal.campana]}
          currentUser={currentUser}
          onClose={() => {
            setIsDetailModalOpen(false);
            setViewingAnimal(null);
          }}
          onEdit={(animal) => {
            setIsDetailModalOpen(false);
            handleEditAnimalClick(animal);
          }}
          onReoccupyPlaza={(animal) => {
            setIsDetailModalOpen(false);
            setAssigningVacantPlaza(animal);
          }}
          movements={movements}
          onOpenEntrada={(_remesaId) => {
            setIsDetailModalOpen(false);
            handleSelectTab('ENTRADAS');
          }}
        />
      )}

      {/* 3. Register Movement Modal */}
      {isMovementModalOpen && (
        <MovementModal
          isOpen={isMovementModalOpen}
          onClose={() => {
            setIsMovementModalOpen(false);
            setMovementTargetAnimal(null);
            setMovementTargetStallion(null);
          }}
          onSaveMovement={handleSaveMovement}
          animals={animals}
          stallions={stallions}
          selectedAnimal={movementTargetAnimal}
          selectedStallion={movementTargetStallion}
          activeCampaign={activeCampaign}
          currentUser={currentUser!}
        />
      )}

      {/* 4. Login Modal para cambiar de usuario */}
      {isLoginModalOpen && (
        <LoginModal
          isOpen={isLoginModalOpen}
          onClose={() => setIsLoginModalOpen(false)}
          onLoginSuccess={handleLogin}
        />
      )}

      {/* 5. Assign Animal to Vacant Plaza Modal */}
      {assigningVacantPlaza && (
        <AssignPlazaModal
          isOpen={!!assigningVacantPlaza}
          onClose={() => setAssigningVacantPlaza(null)}
          vacantPlaza={assigningVacantPlaza}
          allAnimals={animals}
          currentUser={currentUser!}
          onConfirmReentry={handleConfirmReentry}
          onOpenCreateNew={handleOpenCreateNewForPlaza}
        />
      )}

      {/* 6. Restore Animal to Free Plaza Modal */}
      {restoringAnimalData && (
        <RestoreAnimalModal
          isOpen={!!restoringAnimalData}
          onClose={() => setRestoringAnimalData(null)}
          animal={restoringAnimalData.animal}
          previousMovement={restoringAnimalData.movement}
          owners={owners}
          animals={animals}
          activeCampaign={activeCampaign}
          currentUser={currentUser!}
          onConfirmRestore={handleConfirmRestoreAnimal}
        />
      )}

      {/* 7. Subir o Vincular Documento Compartido Multi-Animal */}
      {batchDocConfig.isOpen && (
        <BatchDocumentModal
          isOpen={batchDocConfig.isOpen}
          onClose={() => setBatchDocConfig({ isOpen: false })}
          activeCampaign={activeCampaign}
          animals={animals}
          stallions={stallions}
          owners={owners}
          defaultEspecieFilter={batchDocConfig.defaultEspecieFilter}
          initialOwnerName={batchDocConfig.initialOwnerName}
          existingDoc={batchDocConfig.existingDoc}
          sourceEntityId={batchDocConfig.sourceEntityId}
          onCompleted={({ updatedAnimals, updatedStallions }) => {
            if (updatedAnimals.length > 0) {
              const updatedMap = new Map(updatedAnimals.map((a) => [a.id, a]));
              setAnimals((prev) => prev.map((a) => updatedMap.get(a.id) || a));
              if (editingAnimal && updatedMap.has(editingAnimal.id)) {
                setEditingAnimal(updatedMap.get(editingAnimal.id)!);
              }
            }
            if (updatedStallions.length > 0) {
              const updatedStMap = new Map(updatedStallions.map((s) => [s.id, s]));
              setStallions((prev) => prev.map((s) => updatedStMap.get(s.id) || s));
            }
            const scopesToSync: TabSyncScope[] = [];
            if (updatedAnimals.length > 0) scopesToSync.push('animals');
            if (updatedStallions.length > 0) scopesToSync.push('stallions');
            if (scopesToSync.length > 0) notifyTabsDataChanged(scopesToSync);
          }}
        />
      )}
      </Suspense>

      {/* Bottom Municipal Footer */}
      <div className="print:hidden">
        <Footer currentUser={currentUser} />
      </div>

      {/* Sistema Global de Modales y Diálogos Municipales */}
      <MunicipalModal />
    </div>
  );
}
