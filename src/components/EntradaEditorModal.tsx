import React, { useState, useEffect, useMemo } from 'react';
import {
  EntradaRemesa,
  EntradaPersona,
  EntradaAnimal,
  Animal,
  Owner,
  User,
} from '../types/marisma';
import { ApiService } from '../services/apiService';
import { apiClient } from '../services/apiClient';
import { dialogService } from '../services/dialogService';
import { EnviandoEmailModal } from './EnviandoEmailModal';
import { DocumentViewerModal, DocumentToView } from './DocumentViewerModal';
import { acquireBodyScrollLock } from '../utils/scrollLock';
import {
  MIXED_FAENA,
  isMixedFaena,
  requiresAnimalsFaena,
  getPersonaAnimalesByFaena,
  formatFaenaXlsx,
  formatPlazasXlsx,
  formatChipsXlsx,
} from '../utils/entradaFormatting';
import {
  X,
  Plus,
  Trash2,
  Calendar,
  Users,
  Send,
  Download,
  FileText,
  Upload,
  CheckCircle,
  AlertCircle,
  Clock,
  Car,
  Search,
  Paperclip,
  Loader2,
  ChevronRight,
  ExternalLink,
  ShieldAlert,
  ArrowLeft,
  Eye,
  Check,
  ChevronLeft,
  Star,
  UserPlus,
} from 'lucide-react';

const normalizeText = (s?: string | null): string =>
  (s || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

const hasChangesAfterSent = (remesa: EntradaRemesa): boolean => {
  if (remesa.estado !== 'ENVIADO' || !remesa.fechaEnvioEmail || !remesa.actualizadoEn) return false;
  const sentMs = new Date(remesa.fechaEnvioEmail).getTime();
  const updatedMs = new Date(remesa.actualizadoEn).getTime();
  if (isNaN(sentMs) || isNaN(updatedMs)) return false;
  return updatedMs - sentMs > 5000;
};

const formatFechaHora = (fechaIso?: string): string => {
  if (!fechaIso) return '';
  try {
    const d = new Date(fechaIso);
    if (isNaN(d.getTime())) return '';
    return `${d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' })} · ${d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`;
  } catch {
    return '';
  }
};

interface EntradaEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  remesa: EntradaRemesa | null;
  onSaved: (saved: EntradaRemesa) => void;
  animals: Animal[];
  owners: Owner[];
  activeCampaign: string;
  currentUser: User;
  readOnly?: boolean;
  onAnimalsUpdated?: () => void;
  existingRemesas?: EntradaRemesa[];
  onSwitchToRemesa?: (targetRemesa: EntradaRemesa) => void;
}

export const EntradaEditorModal: React.FC<EntradaEditorModalProps> = ({
  isOpen,
  onClose,
  remesa,
  onSaved,
  animals,
  owners,
  activeCampaign,
  currentUser,
  readOnly: readOnlyProp = false,
  onAnimalsUpdated,
  existingRemesas = [],
  onSwitchToRemesa,
}) => {
  const readOnly = readOnlyProp || currentUser.rol !== 'ADMINISTRADOR';
  const modalRef = React.useRef<HTMLDivElement>(null);
  const titularDropdownRef = React.useRef<HTMLDivElement>(null);
  const acompDropdownRef = React.useRef<HTMLDivElement>(null);
  const autofillNonce = useMemo(() => Math.random().toString(36).slice(2, 8), []);
  const unsavedGuiasRef = React.useRef<
    Map<string, { guiaArchivoUrl: string; guiaDocumentoId?: string; animalId?: string | null }>
  >(new Map());

  // Cerrar desplegables al hacer clic fuera del buscador (evita fallos de onBlur con botones)
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDownOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (titularDropdownRef.current && !titularDropdownRef.current.contains(target)) {
        setIsTitularDropdownOpen(false);
      }
      if (acompDropdownRef.current && !acompDropdownRef.current.contains(target)) {
        setIsAcompDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDownOutside);
    return () => document.removeEventListener('mousedown', handlePointerDownOutside);
  }, [isOpen]);

  const cleanupUnsavedGuia = async (url?: string | null) => {
    if (!url) return;
    const entry = unsavedGuiasRef.current.get(url);
    if (!entry) return;
    unsavedGuiasRef.current.delete(url);
    try {
      await ApiService.cleanupGuiaTraslado(entry);
      onAnimalsUpdated?.();
    } catch (err) {
      console.warn('No se pudo limpiar guía temporal de R2:', err);
    }
  };

  const cleanupAllUnsavedGuias = async () => {
    const entries = Array.from(unsavedGuiasRef.current.values());
    if (entries.length === 0) return;
    unsavedGuiasRef.current.clear();
    await Promise.all(
      entries.map((entry) => ApiService.cleanupGuiaTraslado(entry).catch(() => {}))
    );
    onAnimalsUpdated?.();
  };

  const isSavingRef = React.useRef(false);

  const handleClose = () => {
    if (isSavingRef.current) return;
    void cleanupAllUnsavedGuias();
    onClose();
  };

  const handleCloseRef = React.useRef(handleClose);
  handleCloseRef.current = handleClose;

  const manualAcompOpenRef = React.useRef(false);

  // Focus trap y escape para accesibilidad en modal
  useEffect(() => {
    if (!isOpen) return;
    const releaseScrollLock = acquireBodyScrollLock();

    // Poner el foco en el primer elemento interactivo del modal
    const timer = setTimeout(() => {
      if (modalRef.current) {
        const focusableElements = modalRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusableElements.length > 0) {
          focusableElements[0].focus();
        }
      }
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isSavingRef.current) return;
        if (manualAcompOpenRef.current) {
          setManualAcompModal(null);
          return;
        }
        handleCloseRef.current();
        return;
      }

      if (e.key === 'Tab' && modalRef.current) {
        const focusables = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);

        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      clearTimeout(timer);
      releaseScrollLock();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);
  // Animales censados (equinos y bovinos) de la campaña correspondiente, desduplicados por microchip/crotal o plaza
  const equinos = useMemo(() => {
    const targetCamp = remesa?.campana || activeCampaign;
    let list = animals.filter(
      (a) => (!a.campana || a.campana === targetCamp) && !a.esPlazaVacante
    );
    if (list.length === 0) {
      list = animals.filter((a) => !a.esPlazaVacante);
    }
    const map = new Map<string, Animal>();
    for (const a of list) {
      const chip = (a.identificacion1 || '').trim().toUpperCase();
      const plaza = (a.plazaNumero || '').trim().toUpperCase();
      const key = chip || plaza || a.id;
      if (!map.has(key)) {
        map.set(key, a);
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      (a.plazaNumero || '').localeCompare(b.plazaNumero || '', undefined, { numeric: true })
    );
  }, [animals, remesa?.campana, activeCampaign]);

  // Ganaderos únicos desduplicados por DNI y nombre normalizado
  const uniqueOwners = useMemo(() => {
    const targetCamp = remesa?.campana || activeCampaign;
    let list = owners.filter((o) => !o.campana || o.campana === targetCamp);
    if (list.length === 0) list = owners;

    const map = new Map<string, Owner>();
    for (const o of list) {
      const normName = (o.nombreCompleto || '')
        .trim()
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ');

      const normDni = (o.dniCif || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const key = normDni || normName;
      if (!key) continue;

      const existing = map.get(key);
      if (!existing || (!existing.telefono && o.telefono) || (!existing.dniCif && o.dniCif)) {
        map.set(key, o);
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.nombreCompleto.localeCompare(b.nombreCompleto, 'es', { sensitivity: 'base' })
    );
  }, [owners, remesa?.campana, activeCampaign]);

  const [activeTab, setActiveTab] = useState<'DATOS' | 'PREVIEW'>('DATOS');
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(0);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedScheduleType, setSelectedScheduleType] = useState<'MIE_JUE' | 'SAB_DOM' | 'LIBRE'>('MIE_JUE');
  const [extraDate, setExtraDate] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [activeTitularId, setActiveTitularId] = useState<string | null>(null);
  const [isTitularDropdownOpen, setIsTitularDropdownOpen] = useState(false);
  const [isAcompDropdownOpen, setIsAcompDropdownOpen] = useState(false);
  const [acompananteQuery, setAcompananteQuery] = useState('');
  const [showOtherEquinos, setShowOtherEquinos] = useState(false);
  const [showManualEquinoForm, setShowManualEquinoForm] = useState(false);
  const [manualEquinoPlaza, setManualEquinoPlaza] = useState('HI');
  const [manualEquinoChip, setManualEquinoChip] = useState('');
  const [soltarManualPlaza, setSoltarManualPlaza] = useState('HI');
  const [soltarManualChip, setSoltarManualChip] = useState('');
  const [showSoltarCensusSearch, setShowSoltarCensusSearch] = useState(false);
  const [soltarAnimalSearchQuery, setSoltarAnimalSearchQuery] = useState('');

  const resetAnimalPickerStates = () => {
    setAnimalSearchQuery('');
    setOwnAnimalSearchQuery('');
    setShowOtherEquinos(false);
    setShowManualEquinoForm(false);
    setManualEquinoPlaza('HI');
    setManualEquinoChip('');
    setSoltarManualPlaza('HI');
    setSoltarManualChip('');
    setShowSoltarCensusSearch(false);
    setSoltarAnimalSearchQuery('');
  };

  // Estado del formulario
  const [formData, setFormData] = useState<EntradaRemesa>({
    id: '',
    campana: activeCampaign,
    tipoRemesa: 'ORDINARIA',
    tituloOficial: '',
    fechas: [],
    diasTexto: '',
    estado: 'BORRADOR',
    creadoEn: '',
    actualizadoEn: '',
    personas: [],
  });

  const [isSaving, setIsSaving] = useState(false);
  isSavingRef.current = isSaving;

  // Bloquear recarga o cierre accidental de la pestaña mientras se guarda en base de datos
  useEffect(() => {
    if (!isSaving) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isSaving]);
  const [sendingModalData, setSendingModalData] = useState<{
    isOpen: boolean;
    status: 'sending' | 'success' | 'error';
    titulo: string;
    recipients?: string[];
    bcc?: string[];
    errorMessage?: string;
    savedRemesa?: EntradaRemesa;
  }>({
    isOpen: false,
    status: 'sending',
    titulo: '',
  });
  const isSending = sendingModalData.isOpen;
  const [uploadingAnimalId, setUploadingAnimalId] = useState<string | null>(null);
  const [viewingDoc, setViewingDoc] = useState<DocumentToView | null>(null);

  // Buscador de equinos
  const [animalSearchQuery, setAnimalSearchQuery] = useState('');
  const [ownAnimalSearchQuery, setOwnAnimalSearchQuery] = useState('');

  // Submodal Opción 1: Acompañante manual (no censado) con campo DNI opcional
  const [manualAcompModal, setManualAcompModal] = useState<{
    titular: EntradaPersona;
    nombre: string;
    dni: string;
  } | null>(null);
  manualAcompOpenRef.current = Boolean(manualAcompModal);
  const manualAcompDniRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (manualAcompModal) {
      const timer = setTimeout(() => {
        manualAcompDniRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [manualAcompModal]);

  // Carga inicial o reseteo
  useEffect(() => {
    if (isOpen) {
      unsavedGuiasRef.current.clear();
      if (remesa) {
        const loadedPersonas: EntradaPersona[] = remesa.personas
          ? JSON.parse(JSON.stringify(remesa.personas))
          : [];
        setFormData({
          ...remesa,
          personas: loadedPersonas,
        });
        setSelectedDayIndex(0);

        // Detectar tipo de jornada de la remesa cargada
        const firstDateStr = remesa.fechas?.[0];
        if (remesa.tipoRemesa === 'EXTRAORDINARIA' || (remesa.fechas?.length || 0) <= 1) {
          setSelectedScheduleType('LIBRE');
          if (firstDateStr) setExtraDate(firstDateStr);
        } else if (firstDateStr) {
          const [y, m, d] = firstDateStr.split('-').map(Number);
          const dayOfWeek = new Date(y, m - 1, d).getDay();
          setSelectedScheduleType(dayOfWeek === 6 ? 'SAB_DOM' : 'MIE_JUE');
        } else {
          setSelectedScheduleType('MIE_JUE');
        }

        const firstTitular = firstDateStr
          ? loadedPersonas.find((p) => p.esTitular && p.fecha === firstDateStr)
          : loadedPersonas.find((p) => p.esTitular);
        setActiveTitularId(firstTitular?.id || null);
        setWizardStep(firstDateStr ? 2 : 1);
      } else {
        initNewRemesa('MIE_JUE');
        setSelectedScheduleType('MIE_JUE');
        setActiveTitularId(null);
        setWizardStep(1);
      }
      setActiveTab(readOnly ? 'PREVIEW' : 'DATOS');
      setIsTitularDropdownOpen(false);
      setIsAcompDropdownOpen(false);
      setAcompananteQuery('');
      resetAnimalPickerStates();
    }
  }, [isOpen, remesa]);

  // Asistente de cálculo de fechas próximas
  const getNextDates = (day1Index: number, day2Index: number): [Date, Date] => {
    const now = new Date();
    const d1 = new Date(now);
    const diff1 = (day1Index + 7 - now.getDay()) % 7;
    d1.setDate(now.getDate() + (diff1 === 0 ? 7 : diff1));

    const d2 = new Date(d1);
    const diff2 = (day2Index + 7 - d1.getDay()) % 7;
    d2.setDate(d1.getDate() + (diff2 === 0 ? 1 : diff2));

    return [d1, d2];
  };

  const formatDateYMD = (d: Date): string => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const formatDateDM = (d: Date): string => {
    const day = String(d.getDate()).padStart(2, '0');
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}/${m}`;
  };

  const getDayName = (d: Date): string => {
    const names = ['DOMINGO', 'LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES', 'SÁBADO'];
    return names[d.getDay()];
  };

  const getDayShortTitle = (d: Date): string => {
    const names = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    return names[d.getDay()];
  };

  const getDayFullTitle = (d: Date): string => {
    const names = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    return names[d.getDay()];
  };

  const getMonthName = (monthIdx: number): string => {
    const months = [
      'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
      'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];
    return months[monthIdx];
  };

  const computeSchedulePreview = (tipo: 'MIE_JUE' | 'SAB_DOM' | 'LIBRE', customDateYMD?: string) => {
    let dates: Date[] = [];
    let diasTexto = '';

    if (tipo === 'MIE_JUE') {
      dates = getNextDates(3, 4);
      diasTexto = `Miércoles ${dates[0].getDate()} y Jueves ${dates[1].getDate()} de ${getMonthName(dates[1].getMonth())}`;
    } else if (tipo === 'SAB_DOM') {
      dates = getNextDates(6, 0);
      diasTexto = `Sábado ${dates[0].getDate()} y Domingo ${dates[1].getDate()} de ${getMonthName(dates[1].getMonth())}`;
    } else {
      const targetStr = customDateYMD || extraDate;
      const [y, m, d] = targetStr.split('-').map(Number);
      const customDate = y && m && d ? new Date(y, m - 1, d) : new Date();
      dates = [customDate];
      diasTexto = `${getDayFullTitle(customDate)} ${customDate.getDate()} de ${getMonthName(customDate.getMonth())}`;
    }

    const fechasStr = dates.map(formatDateYMD);
    const titulo =
      dates.length > 1
        ? `PERMISOS DE ENTRADA DE GANADEROS PARA LOS DÍAS ${dates.map(formatDateDM).join(' Y ')}`
        : `PERMISOS DE ENTRADA DE GANADEROS PARA EL DÍA ${dates.map(formatDateDM).join(' Y ')}`;
    const shortRangeLabel = dates.map((dt) => `${getDayShortTitle(dt)} ${formatDateDM(dt)}`).join(' y ');

    return {
      dates,
      fechasStr,
      diasTexto,
      titulo,
      shortRangeLabel,
      tipoRemesa: (tipo === 'LIBRE' ? 'EXTRAORDINARIA' : 'ORDINARIA') as 'ORDINARIA' | 'EXTRAORDINARIA',
    };
  };

  const scheduleCardsInfo = useMemo(() => {
    return {
      MIE_JUE: computeSchedulePreview('MIE_JUE'),
      SAB_DOM: computeSchedulePreview('SAB_DOM'),
      LIBRE: computeSchedulePreview('LIBRE', extraDate),
    };
  }, [extraDate]);

  const initNewRemesa = (tipo: 'MIE_JUE' | 'SAB_DOM' | 'LIBRE') => {
    const info = computeSchedulePreview(tipo, extraDate);

    setFormData({
      id: `REM-${Date.now()}`,
      campana: activeCampaign,
      tipoRemesa: info.tipoRemesa,
      tituloOficial: info.titulo,
      fechas: info.fechasStr,
      diasTexto: info.diasTexto,
      estado: 'BORRADOR',
      creadoPorUsuarioId: currentUser.id,
      creadoPorNombre: currentUser.nombreCompleto,
      creadoEn: new Date().toISOString(),
      actualizadoEn: new Date().toISOString(),
      personas: [],
    });
    setSelectedDayIndex(0);
  };

  const applyScheduleType = (tipo: 'MIE_JUE' | 'SAB_DOM' | 'LIBRE', customDateYMD?: string) => {
    if (readOnly) return;
    setSelectedScheduleType(tipo);
    if (customDateYMD) {
      setExtraDate(customDateYMD);
    }
    const info = computeSchedulePreview(tipo, customDateYMD || extraDate);

    setFormData((prev) => {
      const prevFechas = prev.fechas || [];
      const remappedPersonas = (prev.personas || []).map((p) => {
        const oldIdx = prevFechas.indexOf(p.fecha);
        const newIdx = oldIdx >= 0 && oldIdx < info.fechasStr.length ? oldIdx : 0;
        const newFecha = info.fechasStr[newIdx];
        const newDateObj = info.dates[newIdx];
        return {
          ...p,
          fecha: newFecha,
          diaSemana: getDayName(newDateObj),
        };
      });

      return {
        ...prev,
        tipoRemesa: info.tipoRemesa,
        tituloOficial: info.titulo,
        fechas: info.fechasStr,
        diasTexto: info.diasTexto,
        personas: remappedPersonas,
      };
    });
    setSelectedDayIndex(0);
  };

  // Días activos de la remesa
  const activeDays = useMemo(() => {
    return formData.fechas.map((fStr) => {
      const [y, m, d] = fStr.split('-').map(Number);
      const dateObj = new Date(y, m - 1, d);
      return {
        fecha: fStr,
        diaSemana: getDayName(dateObj),
        label: `${getDayName(dateObj)} ${d}/${m}`,
      };
    });
  }, [formData.fechas]);

  const currentDay = activeDays[selectedDayIndex] || activeDays[0];

  // Personas autorizadas del día seleccionado
  const personasDelDia = useMemo(() => {
    if (!currentDay) return [];
    return (formData.personas || []).filter((p) => p.fecha === currentDay.fecha);
  }, [formData.personas, currentDay]);

  const cupoCount = useMemo(() => {
    return personasDelDia.filter((p) => p.nombreApellidos && p.nombreApellidos.trim().length > 0).length;
  }, [personasDelDia]);
  const cupoExcedido = cupoCount > 7;

  // Titulares del día seleccionado
  const titularesDelDia = useMemo(() => {
    return personasDelDia.filter((p) => p.esTitular);
  }, [personasDelDia]);

  const activeTitular = useMemo(() => {
    if (titularesDelDia.length === 0) return null;
    return titularesDelDia.find((t) => t.id === activeTitularId) || titularesDelDia[0];
  }, [titularesDelDia, activeTitularId]);

  // Equinos censados propiedad del titular activo (sugeridos en Paso 4)
  const titularOwnEquinos = useMemo(() => {
    if (!activeTitular || !activeTitular.nombreApellidos?.trim()) return [];
    const targetOwnerNorm = normalizeText(activeTitular.nombreApellidos);
    return equinos.filter((eq) => {
      if (normalizeText(eq.propietario) !== targetOwnerNorm) return false;
      // Excluir solo si ya está asignado a OTRO titular distinto en esta remesa
      const assignedToOther = (formData.personas || []).some(
        (p) =>
          p.id !== activeTitular.id &&
          (p.animales || []).some(
            (a) =>
              a.animalId === eq.id ||
              (a.plazaNumero && normalizeText(a.plazaNumero) === normalizeText(eq.plazaNumero))
          )
      );
      return !assignedToOther;
    });
  }, [equinos, activeTitular, formData.personas]);

  // Acompañantes asociados a un titular concreto
  const getAcompanantesForTitular = (titularId: string) => {
    return personasDelDia.filter((p) => !p.esTitular && p.titularId === titularId);
  };

  // Validación para evitar duplicados de persona en el mismo día
  const validateDuplicates = (): boolean => {
    for (const d of activeDays) {
      const dayPersons = (formData.personas || []).filter(
        (p) => p.fecha === d.fecha && p.nombreApellidos && p.nombreApellidos.trim().length > 0
      );
      const seen = new Set<string>();
      for (const p of dayPersons) {
        const norm = p.nombreApellidos.trim().toUpperCase();
        if (seen.has(norm)) {
          dialogService.showWarning(
            `La persona "${p.nombreApellidos}" figura registrada más de una vez el día ${d.label}.\n\nNo se permite autorizar a una misma persona varias veces en el mismo día. Por favor, elimine la entrada duplicada antes de continuar.`,
            'Persona Duplicada en el Día'
          );
          return false;
        }
        seen.add(norm);
      }
    }
    return true;
  };

  // Añadir Titular al día indicado (o actual) y seleccionarlo
  const handleAddTitular = (
    targetDay = currentDay,
    switchToStep2 = true
  ): EntradaPersona | null => {
    if (!targetDay) return null;
    const newPersona: EntradaPersona = {
      id: `per-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      remesaId: formData.id,
      diaSemana: targetDay.diaSemana,
      fecha: targetDay.fecha,
      esTitular: true,
      dni: '',
      nombreApellidos: '',
      faena: '',
      finca: 'MARISMA DE HINOJOS',
      matriculas: '',
      observacionesRaw: '',
      ordenFila: (formData.personas || []).length,
      animales: [],
    };

    setFormData((prev) => ({
      ...prev,
      personas: [...(prev.personas || []), newPersona],
    }));
    setActiveTitularId(newPersona.id);
    resetAnimalPickerStates();
    setAcompananteQuery('');
    setIsAcompDropdownOpen(false);
    if (switchToStep2) {
      setWizardStep(2);
    }
    return newPersona;
  };

  // Cambiar de pestaña de día en Pasos 2-4
  const handleSwitchDayTab = (idx: number) => {
    const targetDay = activeDays[idx];
    setSelectedDayIndex(idx);
    setIsTitularDropdownOpen(false);
    setIsAcompDropdownOpen(false);
    setAcompananteQuery('');
    resetAnimalPickerStates();

    if (!targetDay) return;
    const titularesOnDay = (formData.personas || []).filter(
      (p) => p.esTitular && p.fecha === targetDay.fecha
    );
    if (titularesOnDay.length > 0) {
      setActiveTitularId(titularesOnDay[0].id);
    } else if (!readOnly && wizardStep >= 2) {
      handleAddTitular(targetDay, true);
    } else {
      setActiveTitularId(null);
    }
  };

  // Detectar si las fechas seleccionadas coinciden con otra remesa ya existente en esta campaña
  const dateConflictInfo = useMemo(() => {
    const selectedDates = new Set(
      (formData.fechas || []).map((f) => String(f || '').trim()).filter(Boolean)
    );
    if (selectedDates.size === 0) {
      return { sentConflict: null as EntradaRemesa | null, draftConflict: null as EntradaRemesa | null };
    }
    const matching = existingRemesas.filter(
      (r) =>
        r.id !== formData.id &&
        r.campana === formData.campana &&
        (r.fechas || []).some((f) => selectedDates.has(String(f || '').trim()))
    );
    return {
      sentConflict: matching.find((r) => r.estado === 'ENVIADO' || r.estado === 'ENVIANDO') || null,
      draftConflict: matching.find((r) => r.estado === 'BORRADOR') || null,
    };
  }, [existingRemesas, formData.id, formData.campana, formData.fechas]);

  // Navegación validada entre los 4 pasos del asistente
  const handleGoToStep = (targetStep: 1 | 2 | 3 | 4) => {
    setIsTitularDropdownOpen(false);
    setIsAcompDropdownOpen(false);

    if (targetStep === 1) {
      setWizardStep(1);
      return;
    }

    if (formData.fechas.length === 0 || !formData.tituloOficial.trim()) {
      dialogService.showWarning(
        'Por favor, seleccione los días de entrada y compruebe el título oficial antes de continuar.',
        'Días de Entrada Requeridos'
      );
      return;
    }

    if (dateConflictInfo.sentConflict && !readOnly) {
      dialogService.showWarning(
        `Ya existe una remesa ENVIADA para estas fechas ("${dateConflictInfo.sentConflict.tituloOficial}").\n\nNo se permite duplicar solicitudes para fechas ya enviadas. Abra la remesa enviada y pulse Editar si necesita hacer cambios.`,
        'Fechas ya Enviadas'
      );
      setWizardStep(1);
      return;
    }

    if (targetStep === 2) {
      if (titularesDelDia.length === 0 && !readOnly) {
        handleAddTitular(currentDay, true);
        return;
      }
      setWizardStep(2);
      return;
    }

    // Al avanzar a Paso 3 o 4, verificar titular con nombre y faena seleccionada (salvo modo solo lectura)
    if (!readOnly) {
      if (!activeTitular || !activeTitular.nombreApellidos.trim()) {
        dialogService.showWarning(
          'Por favor, seleccione un ganadero del censo o escriba el nombre del titular del vehículo antes de continuar.',
          'Titular Obligatorio'
        );
        setWizardStep(2);
        return;
      }
      if (!activeTitular.faena || !activeTitular.faena.trim()) {
        dialogService.showWarning(
          'Por favor, seleccione un Tipo de Faena (Repasar, Soltar, Recoger, Recoger y Soltar, Saneamiento u Otra Faena) antes de continuar.',
          'Tipo de Faena Obligatorio'
        );
        setWizardStep(2);
        return;
      }
    }

    setWizardStep(targetStep);
  };

  // Añadir Acompañante manual o desde texto vinculado a un titular
  const handleAddAcompananteWithName = (
    titular: EntradaPersona,
    nombre: string,
    owner?: Owner,
    manualDni?: string
  ) => {
    if (!currentDay) return;
    const cleanName = nombre.trim().toUpperCase();
    if (!cleanName) return;

    const isDup = (formData.personas || []).some(
      (p) =>
        p.fecha === titular.fecha &&
        normalizeText(p.nombreApellidos) === normalizeText(cleanName)
    );
    if (isDup) {
      dialogService.showWarning(
        `La persona "${cleanName}" ya figura registrada en este mismo día (${currentDay?.label}).\n\nUna persona no puede registrarse dos veces el mismo día.`,
        'Persona Ya Asignada'
      );
      return;
    }

    const matchedOwner =
      owner ||
      uniqueOwners.find((o) => normalizeText(o.nombreCompleto) === normalizeText(cleanName));

    // Si no está en la base de datos de propietarios, abrir submodal (Opción 1) para pedir DNI opcional
    if (!matchedOwner && manualDni === undefined) {
      setIsAcompDropdownOpen(false);
      setManualAcompModal({ titular, nombre: cleanName, dni: '' });
      return;
    }

    const newAcompanante: EntradaPersona = {
      id: `per-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      remesaId: formData.id,
      diaSemana: titular.diaSemana,
      fecha: titular.fecha,
      esTitular: false,
      titularId: titular.id,
      dni: matchedOwner
        ? (matchedOwner.dniCif || '').toUpperCase()
        : (manualDni || '').trim().toUpperCase(),
      nombreApellidos: matchedOwner ? matchedOwner.nombreCompleto.toUpperCase() : cleanName,
      ownerId: matchedOwner?.id || null,
      faena: titular.faena,
      finca: titular.finca || 'MARISMA DE HINOJOS',
      matriculas: '',
      ordenFila: (formData.personas || []).length + 1,
      animales: [],
    };

    setFormData((prev) => ({
      ...prev,
      personas: [...(prev.personas || []), newAcompanante],
    }));
    setAcompananteQuery('');
  };

  // Eliminar persona (si es titular elimina también a sus acompañantes)
  const handleRemovePersona = async (personaId: string) => {
    const persona = (formData.personas || []).find((p) => p.id === personaId);
    if (!persona) return;

    const nombre = persona.nombreApellidos?.trim() || (persona.esTitular ? 'el titular' : 'el acompañante');
    const totalAnimales = (persona.animales || []).length;
    const acompCount = (formData.personas || []).filter((p) => p.titularId === personaId).length;

    // Si es un borrador vacío sin nombre ni acompañantes ni animales, borrar directo sin confirmación molesta
    const isEmptyDraft =
      !persona.nombreApellidos?.trim() && acompCount === 0 && totalAnimales === 0;

    if (!isEmptyDraft) {
      let warningMsg = `¿Está seguro de que desea eliminar a "${nombre}" de esta solicitud de entrada?`;
      if (persona.esTitular && acompCount > 0) {
        warningMsg += ` Al ser titular, también se eliminarán sus ${acompCount} acompañante(s) vinculado(s).`;
      }
      if (totalAnimales > 0) {
        warningMsg += ` Se retirarán también los ${totalAnimales} animal(es) y sus guías asignadas.`;
      }

      const confirmed = await dialogService.confirm({
        title: 'Eliminar Persona de la Solicitud',
        message: warningMsg,
        isDestructive: true,
        confirmText: 'Eliminar',
      });
      if (!confirmed) return;
    }

    const personasAEliminar = (formData.personas || []).filter(
      (p) => p.id === personaId || p.titularId === personaId
    );
    for (const pDel of personasAEliminar) {
      for (const aniDel of pDel.animales || []) {
        if (aniDel.guiaArchivoUrl) {
          void cleanupUnsavedGuia(aniDel.guiaArchivoUrl);
        }
      }
    }

    const remaining = (formData.personas || []).filter(
      (p) => p.id !== personaId && p.titularId !== personaId
    );

    setFormData((prev) => ({
      ...prev,
      personas: remaining,
    }));

    if (persona.esTitular && activeTitularId === personaId) {
      const nextTitularOnDay = remaining.find(
        (p) => p.esTitular && p.fecha === currentDay?.fecha
      );
      if (nextTitularOnDay) {
        setActiveTitularId(nextTitularOnDay.id);
      } else {
        setActiveTitularId(null);
        if (wizardStep > 2) setWizardStep(2);
      }
    }
  };

  // Actualizar campo de persona (si el titular cambia matrícula o faena, sincronizar con acompañantes)
  const handleUpdatePersona = (personaId: string, updates: Partial<EntradaPersona>) => {
    setFormData((prev) => {
      const updatedPersonas = (prev.personas || []).map((p) => {
        if (p.id === personaId) {
          const updated = { ...p, ...updates };
          if (updates.faena === 'REPASAR') {
            updated.animales = [];
          } else if (
            (updates.faena === 'RECOGER' || updates.faena === 'SOLTAR') &&
            updated.animales &&
            updated.animales.length > 0
          ) {
            updated.animales = updated.animales.map((a) => ({
              ...a,
              faena: updates.faena as 'SOLTAR' | 'RECOGER',
            }));
          }
          return updated;
        }
        if (p.titularId === personaId) {
          const syncUpdates: Partial<EntradaPersona> = {};
          if (updates.faena !== undefined) syncUpdates.faena = updates.faena;
          return { ...p, ...syncUpdates };
        }
        return p;
      });
      return { ...prev, personas: updatedPersonas };
    });
  };

  // Autocompletar datos al seleccionar ganadero censado
  const handleSelectOwner = (personaId: string, owner: Owner) => {
    const isDup = (formData.personas || []).some(
      (p) =>
        p.fecha === currentDay?.fecha &&
        p.id !== personaId &&
        p.nombreApellidos.trim().toUpperCase() === owner.nombreCompleto.trim().toUpperCase()
    );
    if (isDup) {
      dialogService.showWarning(
        `La persona "${owner.nombreCompleto}" ya figura registrada en este mismo día (${currentDay?.label}).\n\nUna persona no puede registrarse dos veces el mismo día.`,
        'Persona Ya Asignada'
      );
      return;
    }

    handleUpdatePersona(personaId, {
      nombreApellidos: owner.nombreCompleto,
      dni: owner.dniCif || '',
      ownerId: owner.id || null,
    });
  };

  // Añadir Acompañante desde el censo a un vehículo/titular concreto (sin cerrar el buscador)
  const handleAddAcompananteFromOwner = (titular: EntradaPersona, owner: Owner) => {
    // Control de duplicado: verificar si ya está asignado en este mismo día
    const isDup = (formData.personas || []).some(
      (p) =>
        p.fecha === titular.fecha &&
        p.nombreApellidos.trim().toUpperCase() === owner.nombreCompleto.trim().toUpperCase()
    );
    if (isDup) {
      dialogService.showWarning(
        `La persona "${owner.nombreCompleto}" ya figura registrada en este mismo día (${currentDay?.label}).\n\nUna persona no puede registrarse dos veces el mismo día.`,
        'Persona Ya Asignada'
      );
      return;
    }

    // Comprobar si ya existe una fila de acompañante vacía para este titular
    const existingEmptyAcomp = (formData.personas || []).find(
      (p) =>
        p.fecha === titular.fecha &&
        p.titularId === titular.id &&
        !p.esTitular &&
        !p.nombreApellidos.trim()
    );

    if (existingEmptyAcomp) {
      handleUpdatePersona(existingEmptyAcomp.id, {
        nombreApellidos: owner.nombreCompleto,
        dni: owner.dniCif || '',
        ownerId: owner.id || null,
      });
    } else {
      const newAcomp: EntradaPersona = {
        id: `per-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        remesaId: formData.id,
        diaSemana: titular.diaSemana,
        fecha: titular.fecha,
        esTitular: false,
        titularId: titular.id,
        dni: owner.dniCif || '',
        nombreApellidos: owner.nombreCompleto,
        ownerId: owner.id || null,
        faena: titular.faena,
        finca: titular.finca,
        matriculas: '',
        ordenFila: (formData.personas || []).length + 1,
        animales: [],
      };

      setFormData((prev) => ({
        ...prev,
        personas: [...(prev.personas || []), newAcomp],
      }));
    }
    // NOTA: Para acompañantes, NO cerramos el buscador para permitir seguir añadiendo más acompañantes seguidos
  };

  // Comprueba si una plaza existe en la campaña activa (ya sea vacante u ocupada)
  const plazaExistsInCampaign = (plazaNumero: string): boolean => {
    const normPlaza = normalizeText(plazaNumero);
    if (!normPlaza) return false;
    const targetCamp = remesa?.campana || activeCampaign;
    return animals.some(
      (a) =>
        (!a.campana || a.campana === targetCamp) &&
        normalizeText(a.plazaNumero) === normPlaza
    );
  };

  // Comprueba si la plaza destino de un SOLTAR ya está ocupada por otro animal en la campaña actual
  // (permitida solo si esa misma plaza se está recogiendo en la misma entrada o si es el mismo animal reingresando)
  const findOccupiedPlazaConflict = (
    persona: EntradaPersona,
    plazaNumero: string,
    candidateAnimalId?: string | null
  ): Animal | null => {
    const normPlaza = normalizeText(plazaNumero);
    if (!normPlaza) return null;

    const isPickedUpInSameEntry = (persona.animales || []).some(
      (a) =>
        (a.faena || '').trim().toUpperCase() === 'RECOGER' &&
        normalizeText(a.plazaNumero) === normPlaza
    );
    if (isPickedUpInSameEntry) return null;

    const targetCamp = remesa?.campana || activeCampaign;
    const occupant = animals.find((a) => {
      if (a.campana && a.campana !== targetCamp) return false;
      if (a.esPlazaVacante || a.estadoPresencia === 'PLAZA_VACANTE') return false;
      if (candidateAnimalId && a.id === candidateAnimalId) return false;
      return normalizeText(a.plazaNumero) === normPlaza;
    });

    return occupant || null;
  };

  const formatOccupiedPlazaMessage = (plaza: string, occupant: Animal): string => {
    const nombre = occupant.nombreAnimal?.trim() || 'Animal sin nombre';
    const chip = occupant.identificacion1?.trim() || 'sin microchip/crotal';
    const titular = occupant.propietario?.trim() || 'sin titular';
    return `La plaza ${plaza.trim().toUpperCase()} ya está ocupada por ${nombre} (${chip}, titular: ${titular}) y no figura entre los animales a RECOGER de esta entrada.\n\nSolo se permite soltar en una plaza ocupada si se va a recoger el animal de esa misma plaza en esta misma entrada.`;
  };

  // Añadir Equino a una persona
  const handleAddAnimalToPersona = (
    personaId: string,
    animal: Animal,
    targetFaena?: 'SOLTAR' | 'RECOGER'
  ) => {
    const persona = (formData.personas || []).find((p) => p.id === personaId);
    if (!persona) return;

    // Evitar duplicar el mismo animal en la misma persona
    if (persona.animales?.some((a) => a.animalId === animal.id)) {
      return;
    }

    const entryFaena: 'SOLTAR' | 'RECOGER' =
      targetFaena ?? (persona.faena === 'RECOGER' ? 'RECOGER' : 'SOLTAR');

    if (entryFaena === 'SOLTAR') {
      const occupant = findOccupiedPlazaConflict(persona, animal.plazaNumero, animal.id);
      if (occupant) {
        void dialogService.showWarning(
          formatOccupiedPlazaMessage(animal.plazaNumero, occupant),
          'Plaza Ocupada'
        );
        return;
      }
    }

    const newAnimal: EntradaAnimal = {
      id: `ani-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      remesaId: formData.id,
      personaEntradaId: personaId,
      animalId: animal.id,
      esManual: false,
      plazaNumero: animal.plazaNumero,
      identificacionChip: animal.identificacion1,
      nombreAnimal: animal.nombreAnimal,
      propietarioNombre: animal.propietario,
      faena: entryFaena,
    };

    handleUpdatePersona(personaId, {
      animales: [...(persona.animales || []), newAnimal],
    });

    // Si es RECOGER, mantenemos abierto para marcar varios seguidos; si es SOLTAR limpiamos buscador
    if (entryFaena === 'SOLTAR') {
      if (isMixedFaena(persona.faena)) {
        setSoltarAnimalSearchQuery('');
      } else {
        setAnimalSearchQuery('');
      }
    }
  };

  // Añadir Equino Manual (no censado / excepcional) desde formulario inline
  const handleAddManualAnimal = (
    personaId: string,
    targetFaena?: 'SOLTAR' | 'RECOGER',
    options?: { plaza?: string; chip?: string; fromSoltarForm?: boolean }
  ) => {
    const isSoltarInlineForm = Boolean(options?.fromSoltarForm);
    const plaza = (options?.plaza ?? (isSoltarInlineForm ? soltarManualPlaza : manualEquinoPlaza))
      .trim()
      .toUpperCase();
    const chip = (options?.chip ?? (isSoltarInlineForm ? soltarManualChip : manualEquinoChip))
      .trim()
      .toUpperCase();
    if (!plaza || !chip) {
      dialogService.showWarning(
        'Indique tanto la plaza (ej. HI999) como el número de microchip oficial.',
        'Datos del Equino Incompletos'
      );
      return;
    }

    const persona = (formData.personas || []).find((p) => p.id === personaId);
    if (!persona) return;

    const entryFaena: 'SOLTAR' | 'RECOGER' =
      targetFaena ?? (persona.faena === 'RECOGER' ? 'RECOGER' : 'SOLTAR');

    const isDuplicateEntry = (persona.animales || []).some(
      (a) =>
        a.faena === entryFaena &&
        normalizeText(a.plazaNumero) === normalizeText(plaza) &&
        normalizeText(a.identificacionChip) === normalizeText(chip)
    );
    if (isDuplicateEntry) {
      dialogService.showWarning(
        `El animal con plaza ${plaza} y microchip ${chip} ya está añadido en ${entryFaena}.`,
        'Animal Duplicado'
      );
      return;
    }

    if (entryFaena === 'SOLTAR') {
      if (!plazaExistsInCampaign(plaza)) {
        const targetCamp = remesa?.campana || activeCampaign;
        void dialogService.showWarning(
          `La plaza ${plaza} no existe en la campaña ${targetCamp}. Introduce una plaza registrada en la campaña actual.`,
          'Plaza Inexistente'
        );
        return;
      }
      const occupant = findOccupiedPlazaConflict(persona, plaza, null);
      if (occupant) {
        void dialogService.showWarning(
          formatOccupiedPlazaMessage(plaza, occupant),
          'Plaza Ocupada'
        );
        return;
      }
    }

    const newAnimal: EntradaAnimal = {
      id: `ani-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      remesaId: formData.id,
      personaEntradaId: personaId,
      animalId: null,
      esManual: true,
      plazaNumero: plaza,
      identificacionChip: chip,
      nombreAnimal: 'No censado',
      faena: entryFaena,
    };

    handleUpdatePersona(personaId, {
      animales: [...(persona.animales || []), newAnimal],
    });
    if (isSoltarInlineForm) {
      setSoltarManualPlaza('HI');
      setSoltarManualChip('');
    } else {
      setManualEquinoPlaza('HI');
      setManualEquinoChip('');
      setShowManualEquinoForm(false);
    }
  };

  // Eliminar equino de la persona
  const handleRemoveAnimal = async (personaId: string, animalEntryId: string) => {
    const persona = (formData.personas || []).find((p) => p.id === personaId);
    if (!persona) return;

    const animal = (persona.animales || []).find((a) => a.id === animalEntryId);
    if (animal?.guiaArchivoUrl || animal?.guiaDocumentoId) {
      const confirmed = await dialogService.confirm({
        title: 'Retirar Animal con Guía Adjunta',
        message: `El animal (Plaza ${animal.plazaNumero || 'S/N'}) tiene una guía de traslado adjunta. ¿Está seguro de retirarlo de la solicitud?`,
        isDestructive: true,
        confirmText: 'Retirar Animal',
      });
      if (!confirmed) return;

      if (animal.guiaArchivoUrl) {
        await cleanupUnsavedGuia(animal.guiaArchivoUrl);
      }
    }

    handleUpdatePersona(personaId, {
      animales: (persona.animales || []).filter((a) => a.id !== animalEntryId),
    });
  };

  // Subir Guía de Traslado para un equino
  const handleUploadGuia = async (
    personaId: string,
    animalEntry: EntradaAnimal,
    file: File
  ) => {
    setUploadingAnimalId(animalEntry.id);
    try {
      const previousUnsavedUrl = animalEntry.guiaArchivoUrl;
      const res = await ApiService.uploadGuiaTraslado(file, {
        animalId: animalEntry.animalId ?? undefined,
        remesaId: formData.id,
        personaEntradaId: personaId,
        faena: animalEntry.faena,
        plazaNumero: animalEntry.plazaNumero,
        chip: animalEntry.identificacionChip,
      });

      if (previousUnsavedUrl && previousUnsavedUrl !== res.documentUrl) {
        await cleanupUnsavedGuia(previousUnsavedUrl);
      }
      unsavedGuiasRef.current.set(res.documentUrl, {
        guiaArchivoUrl: res.documentUrl,
        guiaDocumentoId: res.documentId,
        animalId: animalEntry.animalId ?? undefined,
      });

      // Actualizar el equino con la guía subida
      const persona = (formData.personas || []).find((p) => p.id === personaId);
      if (persona) {
        const updatedAnimals = (persona.animales || []).map((a) => {
          if (a.id === animalEntry.id) {
            return {
              ...a,
              guiaDocumentoId: res.documentId,
              guiaArchivoUrl: res.documentUrl,
              guiaArchivoNombre: res.documentName,
            };
          }
          return a;
        });
        handleUpdatePersona(personaId, { animales: updatedAnimals });
        onAnimalsUpdated?.();
        dialogService.showSuccess(
          `La guía de traslado "${res.documentName || file.name}" se ha adjuntado correctamente a la solicitud.`,
          'Guía de Traslado Adjuntada'
        );
      }
    } catch (err: any) {
      dialogService.showError('Error al subir la guía de traslado: ' + err.message);
    } finally {
      setUploadingAnimalId(null);
    }
  };

  // Limpiar borradores vacíos y ordenar jerárquicamente por día: Titular seguido inmediatamente de sus acompañantes
  const getCleanedPersonas = (personasList: EntradaPersona[] = formData.personas || []) => {
    const valid = personasList.filter(
      (p) => p && typeof p.nombreApellidos === 'string' && p.nombreApellidos.trim().length > 0
    );
    const validTitularIds = new Set(valid.filter((p) => p.esTitular).map((p) => p.id));
    const filtered = valid.filter((p) => p.esTitular || !p.titularId || validTitularIds.has(p.titularId));

    const result: EntradaPersona[] = [];
    const usedIds = new Set<string>();
    const fechasEnLista = Array.from(new Set(filtered.map((p) => p.fecha || '')));

    for (const fechaKey of fechasEnLista) {
      const dayItems = filtered.filter((p) => (p.fecha || '') === fechaKey);
      for (const titular of dayItems.filter((p) => p.esTitular)) {
        result.push(titular);
        usedIds.add(titular.id);
        for (const acomp of dayItems.filter((p) => !p.esTitular && p.titularId === titular.id)) {
          result.push(acomp);
          usedIds.add(acomp.id);
        }
      }
      for (const leftover of dayItems) {
        if (!usedIds.has(leftover.id)) {
          result.push(leftover);
          usedIds.add(leftover.id);
        }
      }
    }
    return result;
  };

  // Validación unificada de titular, tipo de faena y duplicados antes de guardar o enviar
  const validateFormBeforePersist = async (
    missingTitularMsg: string
  ): Promise<EntradaPersona[] | null> => {
    if (dateConflictInfo.sentConflict) {
      await dialogService.showWarning(
        `Ya existe una solicitud ENVIADA para estas fechas ("${dateConflictInfo.sentConflict.tituloOficial}").\n\nNo se permite crear ni guardar una remesa duplicada; edita directamente la remesa ya enviada si deseas hacer cambios.`,
        'Fechas ya Enviadas'
      );
      setWizardStep(1);
      setActiveTab('DATOS');
      return null;
    }

    const validPersonas = getCleanedPersonas();
    if (validPersonas.length === 0) {
      await dialogService.showWarning(missingTitularMsg, 'Titular Obligatorio');
      return null;
    }

    const missingFaenaTitular = validPersonas.find((p) => p.esTitular && !p.faena?.trim());
    if (missingFaenaTitular) {
      await dialogService.showWarning(
        `Debe seleccionar un Tipo de Faena para "${missingFaenaTitular.nombreApellidos}" antes de continuar.`,
        'Tipo de Faena Obligatorio'
      );
      const dayIdx = activeDays.findIndex((d) => d.fecha === missingFaenaTitular.fecha);
      if (dayIdx >= 0) setSelectedDayIndex(dayIdx);
      setActiveTitularId(missingFaenaTitular.id);
      setWizardStep(2);
      return null;
    }

    const missingAnimalsTitular = validPersonas.find((p) => {
      if (!p.esTitular || !requiresAnimalsFaena(p.faena)) return false;
      if (isMixedFaena(p.faena)) {
        const { recoger, soltar } = getPersonaAnimalesByFaena(p);
        return recoger.length === 0 || soltar.length === 0;
      }
      return !p.animales || p.animales.length === 0;
    });
    if (missingAnimalsTitular) {
      let msg = `El titular "${missingAnimalsTitular.nombreApellidos}" tiene la faena ${missingAnimalsTitular.faena}, por lo que debe añadir al menos 1 animal en el Paso 4 ("Ganado y Guías") antes de guardar o descargar el documento.`;
      if (isMixedFaena(missingAnimalsTitular.faena)) {
        const { recoger, soltar } = getPersonaAnimalesByFaena(missingAnimalsTitular);
        if (recoger.length === 0 && soltar.length === 0) {
          msg = `El titular "${missingAnimalsTitular.nombreApellidos}" tiene la faena RECOGER Y SOLTAR, por lo que debe añadir al menos 1 animal a RECOGER y 1 animal a SOLTAR en el Paso 4 ("Ganado y Guías").`;
        } else if (recoger.length === 0) {
          msg = `El titular "${missingAnimalsTitular.nombreApellidos}" tiene la faena RECOGER Y SOLTAR y falta añadir al menos 1 animal a RECOGER en el Paso 4 ("Ganado y Guías").`;
        } else {
          msg = `El titular "${missingAnimalsTitular.nombreApellidos}" tiene la faena RECOGER Y SOLTAR y falta añadir al menos 1 animal a SOLTAR en el Paso 4 ("Ganado y Guías").`;
        }
      }
      await dialogService.showWarning(msg, 'Animales Obligatorios');
      const dayIdx = activeDays.findIndex((d) => d.fecha === missingAnimalsTitular.fecha);
      if (dayIdx >= 0) setSelectedDayIndex(dayIdx);
      setActiveTitularId(missingAnimalsTitular.id);
      setWizardStep(4);
      setActiveTab('DATOS');
      return null;
    }

    if (!validateDuplicates()) return null;

    for (const p of validPersonas) {
      if (!p.esTitular) continue;
      const { soltar } = getPersonaAnimalesByFaena(p);
      for (const ani of soltar) {
        const occupant = findOccupiedPlazaConflict(p, ani.plazaNumero, ani.animalId);
        if (occupant) {
          await dialogService.showWarning(
            formatOccupiedPlazaMessage(ani.plazaNumero, occupant),
            'Plaza Ocupada'
          );
          const dayIdx = activeDays.findIndex((d) => d.fecha === p.fecha);
          if (dayIdx >= 0) setSelectedDayIndex(dayIdx);
          setActiveTitularId(p.id);
          setWizardStep(4);
          setActiveTab('DATOS');
          return null;
        }
      }
    }

    return validPersonas;
  };

  // Guardar Borrador o Cambios de Remesa
  const handleSave = async (silent = false) => {
    if (isSaving) return null;
    if (uploadingAnimalId) {
      await dialogService.showWarning(
        'Hay una guía de traslado subiéndose en este momento. Espere unos segundos a que finalice antes de guardar o enviar.',
        'Subida en Curso'
      );
      return null;
    }

    const validPersonas = await validateFormBeforePersist(
      'No es posible guardar o registrar una solicitud de entrada sin ningún titular.\n\nPor favor, añada al menos una persona autorizada o ganadero antes de guardar.'
    );
    if (!validPersonas) return null;

    setIsSaving(true);
    try {
      const payloadToSave: EntradaRemesa = {
        ...formData,
        personas: validPersonas,
      };
      const saved = await ApiService.saveEntrada(payloadToSave);
      unsavedGuiasRef.current.clear();
      setFormData(saved);
      onSaved(saved);
      onAnimalsUpdated?.();
      if (!silent) {
        if (saved.estado === 'ENVIADO' && hasChangesAfterSent(saved)) {
          await dialogService.showSuccess(
            'Cambios guardados. La remesa figura ahora como modificada tras el último envío; recuerda pulsar "Reenviar" o confirmar manualmente si deseas comunicar los cambios.',
            'Cambios Guardados'
          );
        } else if (saved.estado === 'ENVIADO') {
          await dialogService.showSuccess(
            'La remesa permanece al día sin modificaciones pendientes respecto al último envío.',
            'Remesa Guardada'
          );
        } else {
          await dialogService.showSuccess(
            'La solicitud de entrada se ha guardado correctamente como borrador.',
            'Remesa Guardada'
          );
        }
      }
      return saved;
    } catch (err: any) {
      dialogService.showError('Error guardando la remesa: ' + err.message);
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  // Descargar XLSX directo
  const handleDownloadOds = async () => {
    try {
      const saved = await handleSave(true);
      if (!saved) return;
      const shortCamp = (saved.campana || activeCampaign || '2026-2027')
        .trim()
        .replace(/\b20(\d{2})\b/g, '$1')
        .replace(/[\\/:*?"<>|]/g, '-');
      const cleanFileName = `SOLICITUD PERMISOS ENTRADA GANADEROS AYTO HINOJOS ${shortCamp}.xlsx`;
      await ApiService.downloadEntradaOds(saved.id, cleanFileName);
    } catch (err: any) {
      dialogService.showError('Error al descargar el archivo XLSX: ' + err.message);
    }
  };

  // Enviar por Correo Electrónico
  const handleSendEmail = async () => {
    const validPersonas = await validateFormBeforePersist(
      'Debe añadir al menos una persona autorizada o titular antes de enviar el correo a Doñana.'
    );
    if (!validPersonas) return;

    if (formData.estado === 'ENVIADO') {
      const isManual = (formData.destinatariosEmail || '')
        .trim()
        .toLowerCase()
        .startsWith('comunicación manual');
      const fechaStr = formatFechaHora(formData.fechaEnvioEmail || formData.actualizadoEn);
      const confirmed = await dialogService.confirm({
        title: 'Confirmar Reenvío a Doñana',
        type: 'warning',
        message:
          `Esta solicitud ya fue ${isManual ? 'marcada manualmente como enviada' : 'enviada por correo electrónico'}` +
          `${fechaStr ? ` (${fechaStr})` : ''}.\n\nSe guardarán los cambios actuales y se enviará un nuevo correo oficial a Doñana.\n\n¿Deseas continuar con el reenvío?`,
        confirmText: 'Sí, Reenviar Correo',
        cancelText: 'Cancelar',
      });
      if (!confirmed) return;
    } else {
      const confirmed = await dialogService.confirm({
        title: 'Confirmar Envío a Doñana',
        type: 'question',
        message:
          `¿Deseas guardar y enviar por correo electrónico oficial a Doñana la solicitud "${formData.tituloOficial}"?` +
          (formData.diasTexto ? `\n\nJornada: ${formData.diasTexto}` : '') +
          '\n\nSe enviará la hoja oficial .XLSX y las guías sanitarias adjuntas a los destinatarios configurados.',
        confirmText: 'Sí, Enviar Correo',
        cancelText: 'Cancelar',
      });
      if (!confirmed) return;
    }

    setSendingModalData({
      isOpen: true,
      status: 'sending',
      titulo: formData.tituloOficial,
    });

    try {
      const saved = await handleSave(true);
      if (!saved) {
        setSendingModalData({ isOpen: false, status: 'sending', titulo: '' });
        return;
      }

      const res = await ApiService.enviarEntradaEmail(saved.id);
      setFormData(res.remesa);
      setSendingModalData({
        isOpen: true,
        status: 'success',
        titulo: res.remesa.tituloOficial,
        recipients: res.sendResult?.recipients || [],
        bcc: res.sendResult?.bcc || [],
        savedRemesa: res.remesa,
      });
    } catch (err: any) {
      setSendingModalData({
        isOpen: true,
        status: 'error',
        titulo: formData.tituloOficial,
        errorMessage: err.message || 'Error al enviar el correo a Doñana',
      });
    }
  };

  // Marcar directamente como ENVIADO (manual / presencial)
  const handleMarkManualSent = async () => {
    if (isSaving) return;
    if (uploadingAnimalId) {
      await dialogService.showWarning(
        'Hay una guía de traslado subiéndose en este momento. Espere unos segundos a que finalice antes de marcar como enviado.',
        'Subida en Curso'
      );
      return;
    }

    const validPersonas = await validateFormBeforePersist(
      'No es posible formalizar una solicitud de entrada sin ningún titular.'
    );
    if (!validPersonas) return;
    const isReconfirm = formData.estado === 'ENVIADO';
    const confirmed = await dialogService.confirm({
      title: isReconfirm ? 'Confirmar Cambios Manualmente' : 'Formalizar Entrada Manualmente',
      message: isReconfirm
        ? '¿Deseas confirmar manualmente que los cambios realizados en esta solicitud ya han sido comunicados sin enviar correo electrónico?\n\nEsto eliminará el aviso de modificaciones pendientes.'
        : '¿Desea marcar esta solicitud directamente como ENVIADA?\n\nEsta opción formaliza la solicitud sin enviar correo electrónico (útil si la comunicación se ha realizado telefónica o presencialmente).',
      confirmText: isReconfirm ? 'Confirmar Cambios' : 'Marcar como Enviado',
    });
    if (!confirmed) {
      return;
    }
    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const updated: EntradaRemesa = {
        ...formData,
        personas: validPersonas,
        estado: 'ENVIADO',
        fechaEnvioEmail: nowIso,
        destinatariosEmail: 'Comunicación manual / presencial',
        actualizadoEn: nowIso,
      };
      const saved = await ApiService.saveEntrada(updated);
      unsavedGuiasRef.current.clear();
      setFormData(saved);
      onSaved(saved);
      onAnimalsUpdated?.();
      onClose();
    } catch (err: any) {
      dialogService.showError('Error al marcar la remesa como enviada: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  // Nombres de personas ya asignadas en el día actual (para excluirlas de las sugerencias del censo)
  const personasYaAsignadasEnDia = useMemo(() => {
    const set = new Set<string>();
    for (const p of personasDelDia) {
      if (p.nombreApellidos && p.nombreApellidos.trim()) {
        set.add(p.nombreApellidos.trim().toUpperCase());
      }
    }
    return set;
  }, [personasDelDia]);

  // Animales ya añadidos a la remesa completa (para no volver a sugerirlos)
  const animalesYaAsignados = useMemo(() => {
    const idSet = new Set<string>();
    const plazaSet = new Set<string>();
    for (const p of formData.personas || []) {
      for (const a of p.animales || []) {
        if (a.animalId) idSet.add(a.animalId);
        if (a.plazaNumero) plazaSet.add(a.plazaNumero.trim().toUpperCase());
      }
    }
    return { idSet, plazaSet };
  }, [formData.personas]);

  // Filtrado de equinos en el buscador (excluye los ya añadidos y muestra los primeros si está vacío)
  const filteredEquinos = useMemo(() => {
    const disponibles = equinos.filter(
      (a) =>
        !animalesYaAsignados.idSet.has(a.id) &&
        !animalesYaAsignados.plazaSet.has((a.plazaNumero || '').trim().toUpperCase())
    );

    if (!animalSearchQuery.trim()) {
      return disponibles.slice(0, 10);
    }
    const q = animalSearchQuery.toLowerCase().trim();
    return disponibles
      .filter(
        (a) =>
          a.plazaNumero.toLowerCase().includes(q) ||
          a.identificacion1.toLowerCase().includes(q) ||
          a.nombreAnimal.toLowerCase().includes(q) ||
          a.propietario.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [equinos, animalSearchQuery, animalesYaAsignados]);

  // Filtrado de equinos para añadir a SOLTAR en modo mixto (permite otra res en la misma plaza que se recoge)
  const filteredSoltarEquinos = useMemo(() => {
    const disponibles = equinos.filter((a) => !animalesYaAsignados.idSet.has(a.id));

    if (!soltarAnimalSearchQuery.trim()) {
      return disponibles.slice(0, 10);
    }
    const q = soltarAnimalSearchQuery.toLowerCase().trim();
    return disponibles
      .filter(
        (a) =>
          a.plazaNumero.toLowerCase().includes(q) ||
          a.identificacion1.toLowerCase().includes(q) ||
          a.nombreAnimal.toLowerCase().includes(q) ||
          a.propietario.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [equinos, soltarAnimalSearchQuery, animalesYaAsignados]);

  // Helper compartido para filtrar ganaderos censados disponibles en el día actual
  const filterOwnersByQuery = (query: string, includeExactName?: string) => {
    const includeNorm = normalizeText(includeExactName);
    const disponibles = uniqueOwners.filter((o) => {
      const oNorm = normalizeText(o.nombreCompleto);
      if (includeNorm && oNorm === includeNorm) return true;
      return !personasYaAsignadasEnDia.has(oNorm);
    });

    const cleanQ = query.toLowerCase().trim();
    if (!cleanQ) {
      return disponibles.slice(0, 12);
    }
    return disponibles
      .filter(
        (o) =>
          o.nombreCompleto.toLowerCase().includes(cleanQ) ||
          (o.dniCif && o.dniCif.toLowerCase().includes(cleanQ)) ||
          (o.telefono && o.telefono.includes(cleanQ))
      )
      .slice(0, 12);
  };

  const filteredTitularOwners = useMemo(() => {
    if (!activeTitular) return [];
    // Si el texto actual coincide exactamente con un propietario ya seleccionado, mostrar sugerencias alternativas también al abrir
    const exactMatch = uniqueOwners.some(
      (o) => normalizeText(o.nombreCompleto) === normalizeText(activeTitular.nombreApellidos)
    );
    return filterOwnersByQuery(
      exactMatch ? '' : activeTitular.nombreApellidos || '',
      activeTitular.nombreApellidos
    );
  }, [uniqueOwners, activeTitular, personasYaAsignadasEnDia]);

  const filteredAcompOwners = useMemo(() => {
    return filterOwnersByQuery(acompananteQuery);
  }, [uniqueOwners, acompananteQuery, personasYaAsignadasEnDia]);

  const cleanedPersonasForPreview = useMemo(() => getCleanedPersonas(), [formData.personas]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[60] overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="entrada-editor-modal-title"
    >
      <div
        ref={modalRef}
        className="relative bg-white rounded-2xl shadow-2xl max-w-5xl w-full border border-gray-100 overflow-hidden flex flex-col max-h-[95vh]"
      >
        {isSaving && (
          <div
            className="absolute inset-0 z-50 bg-white/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center select-none"
            aria-busy="true"
            role="status"
          >
            <div className="bg-white border border-emerald-200 rounded-2xl shadow-xl px-7 py-6 max-w-sm space-y-3">
              <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
                <Loader2 className="w-6 h-6 text-emerald-700 animate-spin" aria-hidden="true" />
              </div>
              <p className="text-sm sm:text-base font-extrabold text-gray-900">
                Guardando solicitud de entrada…
              </p>
              <p className="text-xs text-gray-600 leading-relaxed">
                Por favor, espera unos segundos y no recargues ni cierres esta ventana hasta que se complete el guardado.
              </p>
            </div>
          </div>
        )}

        {/* Cabecera */}
        <div className="bg-[#0b5333] text-white px-5 py-3.5 flex items-center justify-between select-none shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-emerald-800/90 rounded-lg">
              <FileText className="w-5 h-5 text-emerald-200" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="entrada-editor-modal-title" className="text-base sm:text-lg font-bold">
                  {readOnly
                    ? 'Consulta de Permisos de Entrada'
                    : remesa
                    ? 'Editar Permisos de Entrada'
                    : 'Nueva Solicitud de Entrada a Marisma'}
                </h2>
                {(() => {
                  const isManualSent =
                    formData.estado === 'ENVIADO' &&
                    (formData.destinatariosEmail || '')
                      .trim()
                      .toLowerCase()
                      .startsWith('comunicación manual');
                  const fechaHoraEnvio = formatFechaHora(formData.fechaEnvioEmail || formData.actualizadoEn);
                  const modified = hasChangesAfterSent(formData);
                  return (
                    <>
                      <span
                        className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full flex items-center gap-1 ${
                          formData.estado === 'ENVIANDO'
                            ? 'bg-blue-400 text-blue-950 animate-pulse'
                            : formData.estado === 'ENVIADO'
                            ? 'bg-emerald-400 text-emerald-950'
                            : 'bg-amber-400 text-amber-950'
                        }`}
                        title={
                          formData.estado === 'ENVIADO'
                            ? isManualSent
                              ? 'Marcado como enviado manualmente (comunicación telefónica o presencial)'
                              : `Enviado por correo electrónico a: ${formData.destinatariosEmail || 'Destinatarios configurados'}`
                            : undefined
                        }
                      >
                        {formData.estado === 'ENVIANDO' && <Loader2 className="w-3 h-3 animate-spin" />}
                        {formData.estado === 'ENVIADO'
                          ? `${isManualSent ? 'MARCADO MANUAL' : 'ENVIADO EMAIL'}${fechaHoraEnvio ? ` · ${fechaHoraEnvio}` : ''}`
                          : formData.estado}
                      </span>
                      {modified && (
                        <span
                          className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 flex items-center gap-1"
                          title={`Modificada tras el último envío el ${formatFechaHora(formData.actualizadoEn)}`}
                        >
                          <AlertCircle className="w-3 h-3 shrink-0" />
                          <span>MODIFICADA TRAS ENVÍO</span>
                        </span>
                      )}
                    </>
                  );
                })()}
              </div>
              <p className="text-xs text-emerald-200 truncate max-w-md">
                {formData.diasTexto || formData.tituloOficial}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Pestañas Editor / Previsualización */}
            <div className="bg-emerald-900/80 p-0.5 rounded-lg flex text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('DATOS')}
                className={`px-3 py-1.5 rounded-md font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                  activeTab === 'DATOS' ? 'bg-white text-emerald-900 shadow-xs' : 'text-emerald-200 hover:text-white'
                }`}
              >
                Formulario
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('PREVIEW')}
                className={`px-3 py-1.5 rounded-md font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                  activeTab === 'PREVIEW' ? 'bg-white text-emerald-900 shadow-xs' : 'text-emerald-200 hover:text-white'
                }`}
              >
                Vista Oficial XLSX
              </button>
            </div>

            {readOnly && (
              <button
                type="button"
                onClick={handleClose}
                className="px-3 py-1.5 bg-emerald-800 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs border border-emerald-600/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                title="Volver a la consulta de ganadero"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Volver a la Consulta</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleClose}
              aria-label="Cerrar ventana"
              className="p-1.5 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              title="Cerrar"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Cuerpo del Modal */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-5 flex-1">
          {activeTab === 'DATOS' ? (
            <>
              {/* Stepper de Progreso en 4 Pasos */}
              <nav aria-label="Pasos de la solicitud de entrada" className="bg-gray-50 border border-gray-200 rounded-xl p-2 sm:p-2.5">
                <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { step: 1 as const, label: 'Días de Entrada' },
                    { step: 2 as const, label: 'Titular y Vehículo' },
                    { step: 3 as const, label: 'Acompañantes' },
                    { step: 4 as const, label: 'Ganado y Guías' },
                  ].map((item) => {
                    const isCurrent = wizardStep === item.step;
                    const isCompleted = wizardStep > item.step;
                    return (
                      <li key={item.step}>
                        <button
                          type="button"
                          onClick={() => handleGoToStep(item.step)}
                          aria-current={isCurrent ? 'step' : undefined}
                          className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                            isCurrent
                              ? 'bg-[#008744] text-white shadow-xs'
                              : isCompleted
                              ? 'bg-emerald-50 text-emerald-900 border border-emerald-200 hover:bg-emerald-100'
                              : 'bg-white text-gray-500 border border-gray-200 hover:bg-gray-100 hover:text-gray-800'
                          }`}
                        >
                          <span
                            className={`w-6 h-6 rounded-full text-xs font-black flex items-center justify-center shrink-0 ${
                              isCurrent
                                ? 'bg-white text-[#008744]'
                                : isCompleted
                                ? 'bg-emerald-600 text-white'
                                : 'bg-gray-200 text-gray-600'
                            }`}
                          >
                            {isCompleted ? <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" /> : item.step}
                          </span>
                          <span className="text-xs font-bold truncate">
                            {item.step}. {item.label}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </nav>

              {/* ================= PASO 1: DÍAS DE ENTRADA ================= */}
              {wizardStep === 1 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base sm:text-lg font-black text-gray-900">
                      ¿Para qué días es esta solicitud?
                    </h3>
                    <span className="text-xs font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 px-3 py-1 rounded-full">
                      Campaña {formData.campana}
                    </span>
                  </div>

                  {/* 3 Tarjetas Visuales Grandes para Selección de Jornada */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                    {/* Tarjeta 1: Miércoles y Jueves */}
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => applyScheduleType('MIE_JUE')}
                      className={`relative p-4 rounded-xl border-2 text-left transition cursor-pointer flex flex-col justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-default ${
                        selectedScheduleType === 'MIE_JUE'
                          ? 'border-[#008744] bg-emerald-50/70 shadow-sm'
                          : 'border-gray-200 bg-white hover:border-emerald-300 hover:bg-gray-50/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 w-full">
                        <div className={`p-2 rounded-lg ${selectedScheduleType === 'MIE_JUE' ? 'bg-[#008744] text-white' : 'bg-gray-100 text-gray-600'}`}>
                          <Calendar className="w-5 h-5" aria-hidden="true" />
                        </div>
                        {selectedScheduleType === 'MIE_JUE' && (
                          <span className="w-6 h-6 rounded-full bg-[#008744] text-white flex items-center justify-center">
                            <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
                          </span>
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-black text-gray-900">Miércoles y Jueves</p>
                        <p className="inline-block mt-1 text-xs font-bold text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded-md">
                          {scheduleCardsInfo.MIE_JUE.shortRangeLabel}
                        </p>
                        <p className="text-xs text-gray-500 mt-1.5">Turno ordinario entre semana</p>
                      </div>
                    </button>

                    {/* Tarjeta 2: Sábado y Domingo */}
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => applyScheduleType('SAB_DOM')}
                      className={`relative p-4 rounded-xl border-2 text-left transition cursor-pointer flex flex-col justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-default ${
                        selectedScheduleType === 'SAB_DOM'
                          ? 'border-[#008744] bg-emerald-50/70 shadow-sm'
                          : 'border-gray-200 bg-white hover:border-emerald-300 hover:bg-gray-50/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 w-full">
                        <div className={`p-2 rounded-lg ${selectedScheduleType === 'SAB_DOM' ? 'bg-[#008744] text-white' : 'bg-gray-100 text-gray-600'}`}>
                          <Calendar className="w-5 h-5" aria-hidden="true" />
                        </div>
                        {selectedScheduleType === 'SAB_DOM' && (
                          <span className="w-6 h-6 rounded-full bg-[#008744] text-white flex items-center justify-center">
                            <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
                          </span>
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-black text-gray-900">Sábado y Domingo</p>
                        <p className="inline-block mt-1 text-xs font-bold text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded-md">
                          {scheduleCardsInfo.SAB_DOM.shortRangeLabel}
                        </p>
                        <p className="text-xs text-gray-500 mt-1.5">Turno ordinario fin de semana</p>
                      </div>
                    </button>

                    {/* Tarjeta 3: Día Extraordinario */}
                    <div
                      onClick={() => !readOnly && applyScheduleType('LIBRE', extraDate)}
                      className={`relative p-4 rounded-xl border-2 text-left transition flex flex-col justify-between gap-2.5 ${
                        readOnly ? '' : 'cursor-pointer'
                      } ${
                        selectedScheduleType === 'LIBRE'
                          ? 'border-[#008744] bg-emerald-50/70 shadow-sm'
                          : 'border-gray-200 bg-white hover:border-emerald-300 hover:bg-gray-50/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 w-full">
                        <div className={`p-2 rounded-lg ${selectedScheduleType === 'LIBRE' ? 'bg-[#008744] text-white' : 'bg-gray-100 text-gray-600'}`}>
                          <Star className="w-5 h-5" aria-hidden="true" />
                        </div>
                        {selectedScheduleType === 'LIBRE' && (
                          <span className="w-6 h-6 rounded-full bg-[#008744] text-white flex items-center justify-center">
                            <Check className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
                          </span>
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-black text-gray-900">Día Extraordinario</p>
                        {selectedScheduleType === 'LIBRE' ? (
                          <div className="mt-1.5" onClick={(e) => e.stopPropagation()}>
                            <label htmlFor="extra-date-picker" className="sr-only">
                              Seleccionar fecha extraordinaria
                            </label>
                            <input
                              id="extra-date-picker"
                              type="date"
                              disabled={readOnly}
                              value={extraDate}
                              onChange={(e) => {
                                if (e.target.value) applyScheduleType('LIBRE', e.target.value);
                              }}
                              className="w-full text-xs font-bold px-2.5 py-1 bg-white border border-emerald-400 rounded-md text-emerald-950 focus:ring-2 focus:ring-emerald-600"
                            />
                          </div>
                        ) : (
                          <p className="inline-block mt-1 text-xs font-bold text-gray-600 bg-gray-100 px-2 py-0.5 rounded-md">
                            Fecha personalizada
                          </p>
                        )}
                        <p className="text-xs text-gray-500 mt-1.5">Autorización especial fuera de turno</p>
                      </div>
                    </div>
                  </div>

                  {/* Previsualización y edición del Título Oficial XLSX */}
                  <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="titulo-oficial-ods" className="block text-xs font-bold text-gray-700 mb-1">
                        Título Oficial en el Archivo XLSX
                      </label>
                      <input
                        id="titulo-oficial-ods"
                        type="text"
                        disabled={readOnly}
                        value={formData.tituloOficial}
                        onChange={(e) => setFormData({ ...formData, tituloOficial: e.target.value.toUpperCase() })}
                        className="w-full text-xs px-3 py-2 bg-white border border-gray-300 rounded-lg font-bold text-gray-900 focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 uppercase placeholder:normal-case disabled:bg-gray-100"
                      />
                    </div>

                    <div>
                      <label htmlFor="descripcion-dias-autorizados" className="block text-xs font-bold text-gray-700 mb-1">
                        Descripción de Días Autorizados
                      </label>
                      <input
                        id="descripcion-dias-autorizados"
                        type="text"
                        disabled={readOnly}
                        value={formData.diasTexto}
                        onChange={(e) => setFormData({ ...formData, diasTexto: e.target.value })}
                        className="w-full text-xs px-3 py-2 bg-white border border-gray-300 rounded-lg text-gray-900 focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 disabled:bg-gray-100"
                      />
                    </div>
                  </div>

                  {/* Aviso / Bloqueo si ya existe una remesa para estas fechas */}
                  {!readOnly && dateConflictInfo.sentConflict && (
                    <div className="p-4 bg-rose-50 border-2 border-rose-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="space-y-0.5">
                          <p className="text-xs sm:text-sm font-black text-rose-950">
                            Ya existe una solicitud ENVIADA para estas fechas
                          </p>
                          <p className="text-xs text-rose-800">
                            Remesa existente: <strong>{dateConflictInfo.sentConflict.tituloOficial}</strong>. Para añadir o cambiar datos de esos días, edita la remesa ya enviada en lugar de crear una duplicada.
                          </p>
                        </div>
                      </div>
                      {onSwitchToRemesa && (
                        <button
                          type="button"
                          onClick={() => onSwitchToRemesa(dateConflictInfo.sentConflict!)}
                          className="px-3.5 py-2 bg-rose-700 hover:bg-rose-800 text-white rounded-lg text-xs font-bold transition shrink-0 cursor-pointer shadow-xs"
                        >
                          Abrir remesa enviada para editar
                        </button>
                      )}
                    </div>
                  )}

                  {!readOnly && !dateConflictInfo.sentConflict && dateConflictInfo.draftConflict && (
                    <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <p className="text-xs font-bold text-amber-950">
                            Ya existe un borrador para estas fechas ({dateConflictInfo.draftConflict.tituloOficial})
                          </p>
                          <p className="text-[11px] text-amber-800">
                            Puedes abrir ese borrador existente para continuar trabajando en la misma solicitud.
                          </p>
                        </div>
                      </div>
                      {onSwitchToRemesa && (
                        <button
                          type="button"
                          onClick={() => onSwitchToRemesa(dateConflictInfo.draftConflict!)}
                          className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition shrink-0 cursor-pointer"
                        >
                          Abrir borrador existente
                        </button>
                      )}
                    </div>
                  )}

                  {/* Botón Siguiente del Paso 1 */}
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      disabled={!readOnly && Boolean(dateConflictInfo.sentConflict)}
                      onClick={() => handleGoToStep(2)}
                      className="px-5 py-2.5 bg-[#008744] hover:bg-[#00743a] disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold rounded-xl shadow-sm transition flex items-center gap-2 cursor-pointer"
                    >
                      <span>Siguiente: Titular y Vehículo</span>
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              {/* ================= PASOS 2, 3 y 4 ================= */}
              {wizardStep >= 2 && (
                <div className="space-y-4">
                  {/* Barra Superior Compartida: Pestañas por Día + Indicador de Cupo */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      {activeDays.map((d, idx) => {
                        const countDia = (formData.personas || []).filter(
                          (p) => p.fecha === d.fecha && p.nombreApellidos && p.nombreApellidos.trim().length > 0
                        ).length;
                        return (
                          <button
                            key={d.fecha}
                            type="button"
                            onClick={() => handleSwitchDayTab(idx)}
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                              selectedDayIndex === idx
                                ? 'bg-[#008744] text-white shadow-xs'
                                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                            }`}
                          >
                            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{d.label}</span>
                            <span
                              className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                                selectedDayIndex === idx
                                  ? 'bg-emerald-900 text-emerald-100'
                                  : 'bg-gray-300 text-gray-800'
                              }`}
                            >
                              {countDia}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Indicador de Cupo del Día */}
                    <div
                      className={`flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border ${
                        cupoExcedido
                          ? 'bg-amber-50 text-amber-900 border-amber-300'
                          : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                      }`}
                    >
                      {cupoExcedido ? (
                        <ShieldAlert className="w-4 h-4 text-amber-600" aria-hidden="true" />
                      ) : (
                        <Users className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                      )}
                      <span>
                        Cupo del día: {cupoCount} / 7 personas {cupoExcedido && '(Excepcional)'}
                      </span>
                    </div>
                  </div>

                  {/* Selector Rápido de Vehículos del Día (si hay al menos 1) */}
                  {titularesDelDia.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-gray-500 mr-1">Vehículos en {currentDay?.label}:</span>
                        {titularesDelDia.map((t, idx) => {
                          const isSelected = activeTitular?.id === t.id;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                setActiveTitularId(t.id);
                                setIsTitularDropdownOpen(false);
                                setIsAcompDropdownOpen(false);
                                resetAnimalPickerStates();
                              }}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                                isSelected
                                  ? 'bg-emerald-800 text-white shadow-2xs'
                                  : 'bg-white text-gray-700 border border-gray-300 hover:bg-emerald-50'
                              }`}
                            >
                              <Car className="w-3 h-3" aria-hidden="true" />
                              <span className="truncate max-w-[160px]">
                                #{idx + 1} · {t.nombreApellidos?.trim() || 'Nuevo vehículo'}
                              </span>
                            </button>
                          );
                        })}

                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => handleAddTitular(currentDay, true)}
                            className="px-2.5 py-1 rounded-lg text-xs font-bold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 transition flex items-center gap-1 cursor-pointer"
                            title={`Añadir otro vehículo a ${currentDay?.label}`}
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Otro Vehículo</span>
                          </button>
                        )}
                      </div>

                      {!readOnly && activeTitular && (
                        <button
                          type="button"
                          onClick={() => handleRemovePersona(activeTitular.id)}
                          className="p-1 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-md transition cursor-pointer flex items-center gap-1 text-xs"
                          title="Eliminar este vehículo y sus acompañantes"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="text-[11px] font-bold">Eliminar Vehículo</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Si no hay vehículo activo (ej. modo solo lectura en día vacío) */}
                  {!activeTitular ? (
                    <div className="p-8 text-center bg-gray-50 border border-dashed border-gray-300 rounded-xl space-y-2.5">
                      <Car className="w-8 h-8 mx-auto text-gray-400" aria-hidden="true" />
                      <p className="text-xs font-bold text-gray-600">
                        No hay vehículos ni personas registradas para {currentDay?.label}
                      </p>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => handleAddTitular(currentDay, true)}
                          className="px-4 py-2 bg-[#008744] hover:bg-[#00743a] text-white text-xs font-bold rounded-lg transition inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                        >
                          <Plus className="w-4 h-4" aria-hidden="true" />
                          <span>Añadir Primer Vehículo</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* ================= PASO 2: TITULAR, VEHÍCULO Y FAENA ================= */}
                      {wizardStep === 2 && (
                        <div className="rounded-2xl border border-gray-200 bg-white shadow-xs p-4 sm:p-5 space-y-4">
                          <div className="flex items-center justify-between border-b border-gray-100 pb-2.5">
                            <h3 className="text-sm sm:text-base font-black text-gray-900 flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-md bg-emerald-800 text-white text-xs font-black">
                                Vehículo #{titularesDelDia.findIndex((t) => t.id === activeTitular.id) + 1}
                              </span>
                              <span>Datos del Titular y Faena</span>
                            </h3>
                          </div>

                          {/* Buscador Único Integrado para Titular */}
                          <div ref={titularDropdownRef} className="relative">
                            <span className="block text-xs font-bold text-gray-700 mb-1">
                              Titular (buscar en censo o escribir nombre)
                            </span>
                            <div className="relative">
                              <Search className="w-4 h-4 text-emerald-700 absolute left-3 top-2.5 pointer-events-none" aria-hidden="true" />
                              <input
                                id={`fld-${autofillNonce}-${activeTitular.id}-t`}
                                name={`fld-${autofillNonce}-${activeTitular.id}-t`}
                                type="text"
                                role="combobox"
                                aria-label="Buscar titular en censo o escribir nombre"
                                aria-autocomplete="list"
                                aria-expanded={isTitularDropdownOpen}
                                autoComplete="one-time-code"
                                data-lpignore="true"
                                data-form-type="other"
                                spellCheck={false}
                                disabled={readOnly}
                                value={activeTitular.nombreApellidos}
                                onFocus={() => {
                                  if (!readOnly) setIsTitularDropdownOpen(true);
                                }}
                                onClick={() => {
                                  if (!readOnly) setIsTitularDropdownOpen(true);
                                }}
                                onChange={(e) => {
                                  handleUpdatePersona(activeTitular.id, {
                                    nombreApellidos: e.target.value.toUpperCase(),
                                    ownerId: null,
                                  });
                                  setIsTitularDropdownOpen(true);
                                }}
                                placeholder="Escriba nombre o apellidos para buscar en el censo o añadir nuevo..."
                                className="w-full text-xs sm:text-sm pl-9 pr-9 py-2 bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 font-semibold text-gray-900 disabled:bg-gray-50"
                                required
                              />
                              {!readOnly && activeTitular.nombreApellidos && (
                                <button
                                  type="button"
                                  aria-label="Limpiar titular seleccionado"
                                  onClick={() => {
                                    handleUpdatePersona(activeTitular.id, {
                                      nombreApellidos: '',
                                      dni: '',
                                      ownerId: null,
                                    });
                                    setIsTitularDropdownOpen(true);
                                  }}
                                  className="absolute right-2.5 top-2 p-1 text-gray-400 hover:text-gray-700 rounded-md cursor-pointer"
                                  title="Limpiar campo"
                                >
                                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>

                            {/* Desplegable de Sugerencias del Censo */}
                            {isTitularDropdownOpen && !readOnly && filteredTitularOwners.length > 0 && (
                              <div className="absolute z-20 mt-1 w-full bg-white border border-emerald-200 rounded-xl shadow-lg max-h-52 overflow-y-auto divide-y divide-gray-100">
                                <div className="px-3 py-1.5 bg-emerald-50/80 text-[11px] font-bold text-emerald-900 sticky top-0">
                                  Ganaderos del censo (pulse para seleccionar y autocompletar):
                                </div>
                                {filteredTitularOwners.map((owner) => (
                                  <button
                                    key={owner.id}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      handleSelectOwner(activeTitular.id, owner);
                                      setIsTitularDropdownOpen(false);
                                    }}
                                    className="w-full px-3 py-2 text-left hover:bg-emerald-50 transition flex items-center justify-between gap-2 cursor-pointer"
                                  >
                                    <div>
                                      <p className="text-xs font-bold text-gray-900">{owner.nombreCompleto}</p>
                                      <p className="text-[11px] text-gray-500 font-mono">
                                        {owner.dniCif ? `DNI: ${owner.dniCif}` : 'Sin DNI'}
                                      </p>
                                    </div>
                                    <span className="text-[11px] font-bold text-emerald-700 shrink-0">Seleccionar</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* DNI, Matrícula (para Observaciones) y Observaciones */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <span className="block text-xs font-bold text-gray-700 mb-1">
                                DNI del Titular
                              </span>
                              <input
                                id={`fld-${autofillNonce}-${activeTitular.id}-dni`}
                                name={`fld-${autofillNonce}-${activeTitular.id}-dni`}
                                type="text"
                                autoComplete="one-time-code"
                                data-lpignore="true"
                                data-form-type="other"
                                disabled={readOnly}
                                value={activeTitular.dni || ''}
                                onChange={(e) => handleUpdatePersona(activeTitular.id, { dni: e.target.value.toUpperCase() })}
                                placeholder="EJ. 12345678A"
                                className="w-full text-xs sm:text-sm px-3 py-2 bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-600 font-mono uppercase placeholder:normal-case disabled:bg-gray-50"
                              />
                            </div>

                            <div>
                              <span className="block text-xs font-bold text-gray-700 mb-1 flex items-center gap-1">
                                <Car className="w-3.5 h-3.5 text-gray-500" aria-hidden="true" />
                                <span>Matrícula (Observaciones)</span>
                              </span>
                              <input
                                id={`fld-${autofillNonce}-${activeTitular.id}-mat`}
                                name={`fld-${autofillNonce}-${activeTitular.id}-mat`}
                                type="text"
                                autoComplete="one-time-code"
                                data-lpignore="true"
                                data-form-type="other"
                                disabled={readOnly}
                                value={activeTitular.matriculas || ''}
                                onChange={(e) => handleUpdatePersona(activeTitular.id, { matriculas: e.target.value.toUpperCase() })}
                                placeholder="EJ. 1012HBB, 1010GHG"
                                className="w-full text-xs sm:text-sm px-3 py-2 bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-600 font-mono uppercase placeholder:normal-case disabled:bg-gray-50"
                              />
                            </div>

                            <div>
                              <span className="block text-xs font-bold text-gray-700 mb-1">
                                Observaciones adicionales
                              </span>
                              <input
                                id={`fld-${autofillNonce}-${activeTitular.id}-obs`}
                                name={`fld-${autofillNonce}-${activeTitular.id}-obs`}
                                type="text"
                                autoComplete="one-time-code"
                                data-lpignore="true"
                                data-form-type="other"
                                disabled={readOnly}
                                value={activeTitular.observacionesRaw || ''}
                                onChange={(e) => handleUpdatePersona(activeTitular.id, { observacionesRaw: e.target.value.toUpperCase() })}
                                placeholder="Opcional..."
                                className="w-full text-xs sm:text-sm px-3 py-2 bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-600 uppercase placeholder:normal-case disabled:bg-gray-50"
                              />
                            </div>
                          </div>

                          {/* Selector Visual de Tipo de Faena */}
                          <div className="space-y-1.5">
                            <span className="block text-xs font-bold text-gray-700">
                              Tipo de Faena <span className="text-rose-600">*</span>
                            </span>
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                              {[
                                { value: 'REPASAR', label: 'Repasar' },
                                { value: 'SOLTAR', label: 'Soltar (Entrada)' },
                                { value: 'RECOGER', label: 'Recoger (Salida)' },
                                {
                                  value: MIXED_FAENA,
                                  label: 'Recoger y Soltar',
                                  title: 'Sustitución en la misma plaza o recoger de una plaza y soltar en otra',
                                },
                                { value: 'SANEAMIENTO', label: 'Saneamiento' },
                                { value: 'OTRO', label: 'Otra Faena' },
                              ].map((fOption) => {
                                const isActive = activeTitular.faena === fOption.value;
                                return (
                                  <button
                                    key={fOption.value}
                                    type="button"
                                    title={fOption.title}
                                    disabled={readOnly}
                                    onClick={() => handleUpdatePersona(activeTitular.id, { faena: fOption.value })}
                                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer disabled:cursor-default ${
                                      isActive
                                        ? 'bg-[#008744] text-white border-[#008744] shadow-xs'
                                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-emerald-50 hover:border-emerald-300'
                                    }`}
                                  >
                                    {fOption.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Navegación Paso 2 */}
                          <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => handleGoToStep(1)}
                              className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs sm:text-sm font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                            >
                              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                              <span>Anterior</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleGoToStep(3)}
                              className="px-5 py-2 bg-[#008744] hover:bg-[#00743a] text-white text-xs sm:text-sm font-bold rounded-xl shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                            >
                              <span>Siguiente: Acompañantes</span>
                              <ChevronRight className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}

                      {/* ================= PASO 3: ACOMPAÑANTES ================= */}
                      {wizardStep === 3 && (() => {
                        const acompList = getAcompanantesForTitular(activeTitular.id);
                        const cupoPct = Math.min(100, Math.round((cupoCount / 7) * 100));
                        return (
                          <div className="space-y-4">
                            {/* Barra Visual de Progreso del Cupo */}
                            <div className={`p-3 rounded-xl border ${cupoExcedido ? 'bg-amber-50 border-amber-300' : 'bg-emerald-50/70 border-emerald-200'}`}>
                              <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                                <span className={cupoExcedido ? 'text-amber-900' : 'text-emerald-950'}>
                                  Cupo {currentDay?.label}: {cupoCount} / 7 personas ocupadas {cupoExcedido && '(Excepcional)'}
                                </span>
                                <span className={cupoExcedido ? 'text-amber-700' : 'text-emerald-700'}>{cupoPct}%</span>
                              </div>
                              <div className="w-full h-2 bg-white/80 rounded-full overflow-hidden border border-gray-200/80">
                                <div
                                  className={`h-full transition-all duration-300 ${cupoExcedido ? 'bg-amber-500' : 'bg-[#008744]'}`}
                                  style={{ width: `${cupoPct}%` }}
                                />
                              </div>
                            </div>

                            <div className="rounded-2xl border border-gray-200 bg-white shadow-xs p-4 sm:p-5 space-y-4">
                              <div className="border-b border-gray-100 pb-2.5">
                                <h3 className="text-sm sm:text-base font-black text-gray-900">
                                  ¿Viajan acompañantes con {activeTitular.nombreApellidos || 'este titular'}?
                                </h3>
                              </div>

                              {/* Buscador Inline Único para Acompañantes */}
                              {!readOnly && (
                                <div ref={acompDropdownRef} className="relative">
                                  <div className="flex items-center gap-2">
                                    <div className="relative flex-1">
                                      <Search className="w-4 h-4 text-emerald-700 absolute left-3 top-2.5 pointer-events-none" aria-hidden="true" />
                                      <input
                                        type="text"
                                        role="combobox"
                                        aria-autocomplete="list"
                                        aria-expanded={isAcompDropdownOpen}
                                        id={`fld-${autofillNonce}-acomp-s`}
                                        name={`fld-${autofillNonce}-acomp-s`}
                                        autoComplete="one-time-code"
                                        data-lpignore="true"
                                        data-form-type="other"
                                        spellCheck={false}
                                        aria-label="Buscar acompañante en el censo o escribir nombre nuevo"
                                        value={acompananteQuery}
                                        onFocus={() => setIsAcompDropdownOpen(true)}
                                        onClick={() => setIsAcompDropdownOpen(true)}
                                        onChange={(e) => {
                                          setAcompananteQuery(e.target.value.toUpperCase());
                                          setIsAcompDropdownOpen(true);
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' && acompananteQuery.trim()) {
                                            e.preventDefault();
                                            handleAddAcompananteWithName(activeTitular, acompananteQuery);
                                          }
                                        }}
                                        placeholder="Buscar acompañante en censo o escribir nombre nuevo..."
                                        className="w-full text-xs sm:text-sm pl-9 pr-3 py-2 bg-white border border-gray-300 rounded-xl uppercase placeholder:normal-case focus:ring-2 focus:ring-emerald-600"
                                      />
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (acompananteQuery.trim()) {
                                          handleAddAcompananteWithName(activeTitular, acompananteQuery);
                                        } else {
                                          setIsAcompDropdownOpen((prev) => !prev);
                                        }
                                      }}
                                      className="px-4 py-2 bg-[#008744] hover:bg-[#00743a] text-white text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 shrink-0 cursor-pointer"
                                    >
                                      <Plus className="w-4 h-4" aria-hidden="true" />
                                      <span>Añadir</span>
                                    </button>
                                  </div>

                                  {isAcompDropdownOpen && filteredAcompOwners.length > 0 && (
                                    <div className="absolute z-20 mt-1 w-full bg-white border border-emerald-200 rounded-xl shadow-lg max-h-52 overflow-y-auto divide-y divide-gray-100">
                                      <div className="px-3 py-1.5 bg-emerald-50/80 text-[11px] font-bold text-emerald-900 sticky top-0">
                                        Ganaderos censados disponibles (pulse para añadir como acompañante):
                                      </div>
                                      {filteredAcompOwners.map((owner) => (
                                        <button
                                          key={owner.id}
                                          type="button"
                                          onMouseDown={(e) => {
                                            e.preventDefault();
                                            handleAddAcompananteWithName(activeTitular, owner.nombreCompleto, owner);
                                            setIsAcompDropdownOpen(false);
                                          }}
                                          className="w-full px-3 py-2 text-left hover:bg-emerald-50 transition flex items-center justify-between gap-2 cursor-pointer"
                                        >
                                          <div>
                                            <p className="text-xs font-bold text-gray-900">{owner.nombreCompleto}</p>
                                            <p className="text-[11px] text-gray-500 font-mono">
                                              {owner.dniCif ? `DNI: ${owner.dniCif}` : 'Sin DNI'}
                                            </p>
                                          </div>
                                          <Plus className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Lista de Acompañantes Añadidos */}
                              {acompList.length === 0 ? (
                                <div className="p-4 bg-gray-50 border border-dashed border-gray-300 rounded-xl text-center">
                                  <p className="text-xs text-gray-500 italic">
                                    No viajan acompañantes en este vehículo. Si viaja solo, pulsa directamente en Siguiente.
                                  </p>
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  {acompList.map((acomp) => (
                                    <div
                                      key={acomp.id}
                                      className="p-3 bg-emerald-50/40 border border-emerald-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                                          <Users className="w-3.5 h-3.5" aria-hidden="true" />
                                        </div>
                                        <div className="min-w-0">
                                          <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                                            {acomp.nombreApellidos}
                                          </p>
                                          <span className="text-[10px] font-bold text-emerald-700">
                                            {acomp.ownerId ? 'Socio Censado' : 'Acompañante Manual'}
                                          </span>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-2 shrink-0">
                                        <input
                                          type="text"
                                          id={`fld-${autofillNonce}-acomp-dni-${acomp.id}`}
                                          name={`fld-${autofillNonce}-acomp-dni-${acomp.id}`}
                                          autoComplete="one-time-code"
                                          data-lpignore="true"
                                          data-form-type="other"
                                          disabled={readOnly}
                                          aria-label={`DNI de ${acomp.nombreApellidos}`}
                                          value={acomp.dni || ''}
                                          onChange={(e) => handleUpdatePersona(acomp.id, { dni: e.target.value.toUpperCase() })}
                                          placeholder="Sin DNI (opcional)"
                                          className={`w-36 text-xs px-2.5 py-1.5 border rounded-lg focus:ring-2 font-mono uppercase disabled:bg-gray-50 placeholder:normal-case ${
                                            !acomp.dni?.trim()
                                              ? 'border-amber-400 bg-amber-50/80 text-amber-950 placeholder:text-amber-700/80 focus:ring-amber-500'
                                              : 'border-gray-300 bg-white text-gray-900 focus:ring-emerald-600'
                                          }`}
                                        />
                                        {!readOnly && (
                                          <button
                                            type="button"
                                            aria-label={`Eliminar acompañante ${acomp.nombreApellidos}`}
                                            onClick={() => handleRemovePersona(acomp.id)}
                                            className="p-1.5 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                            title="Eliminar acompañante"
                                          >
                                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Navegación Paso 3 */}
                              <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-3">
                                <button
                                  type="button"
                                  onClick={() => handleGoToStep(2)}
                                  className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs sm:text-sm font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                                >
                                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                                  <span>Anterior</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleGoToStep(4)}
                                  className="px-5 py-2 bg-[#008744] hover:bg-[#00743a] text-white text-xs sm:text-sm font-bold rounded-xl shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                                >
                                  <span>Siguiente: Ganado y Guías</span>
                                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* ================= PASO 4: GANADO Y GUÍAS SANITARIAS ================= */}
                      {wizardStep === 4 && (() => {
                        const isMixed = isMixedFaena(activeTitular.faena);
                        const requiresAnimals = requiresAnimalsFaena(activeTitular.faena);
                        const { recoger: recogerAnimales, soltar: soltarAnimales } =
                          getPersonaAnimalesByFaena(activeTitular);
                        const uniqueRecogerPlazas = Array.from(
                          new Set(
                            recogerAnimales
                              .map((a) => (a.plazaNumero || '').trim().toUpperCase())
                              .filter(Boolean)
                          )
                        );
                        const ownAnimalIds = new Set(titularOwnEquinos.map((e) => e.id));
                        const baseAnimalsForRecogerSection = isMixed
                          ? recogerAnimales
                          : activeTitular.animales || [];
                        const extraSelectedAnimals = baseAnimalsForRecogerSection.filter(
                          (ani) => !ani.animalId || !ownAnimalIds.has(ani.animalId)
                        );
                        const primaryTargetFaena: 'SOLTAR' | 'RECOGER' =
                          isMixed || activeTitular.faena === 'RECOGER' ? 'RECOGER' : 'SOLTAR';

                        const renderGuiaActions = (ani: EntradaAnimal) => (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {ani.guiaArchivoUrl ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setViewingDoc({
                                      nombre:
                                        ani.guiaArchivoNombre ||
                                        `Guía Traslado - ${ani.plazaNumero || ani.identificacionChip || 'Equino'}`,
                                      url: ani.guiaArchivoUrl,
                                      tipo: 'GUIA_SANITARIA',
                                      tamano: 'Adjunto en Entrada',
                                    })
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 hover:text-emerald-950 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 rounded-lg border border-emerald-300 transition cursor-pointer"
                                  title="Examinar guía adjunta en pantalla"
                                >
                                  <Eye className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                                  <span className="truncate max-w-[140px]">
                                    {ani.guiaArchivoNombre || 'Guía PDF adjunta ✓'}
                                  </span>
                                </button>
                                {!readOnly && (
                                  <label
                                    className="p-1.5 text-gray-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg cursor-pointer transition"
                                    title="Cambiar guía de traslado"
                                  >
                                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                                    <input
                                      type="file"
                                      accept=".pdf,image/png,image/jpeg"
                                      disabled={uploadingAnimalId === ani.id}
                                      className="hidden"
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) handleUploadGuia(activeTitular.id, ani, file);
                                      }}
                                    />
                                  </label>
                                )}
                              </>
                            ) : !readOnly ? (
                              <label className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:text-blue-900 bg-white hover:bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg cursor-pointer transition">
                                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{uploadingAnimalId === ani.id ? 'Subiendo...' : 'Subir Guía PDF'}</span>
                                <input
                                  type="file"
                                  accept=".pdf,image/png,image/jpeg"
                                  disabled={uploadingAnimalId === ani.id}
                                  className="hidden"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) handleUploadGuia(activeTitular.id, ani, file);
                                  }}
                                />
                              </label>
                            ) : (
                              <span className="text-[11px] text-gray-400 italic">Sin guía adjunta</span>
                            )}
                          </div>
                        );

                        return (
                          <div className="space-y-4">
                            <div className="rounded-2xl border border-gray-200 bg-white shadow-xs p-4 sm:p-5 space-y-4">
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-2.5">
                                <h3 className="text-sm sm:text-base font-black text-gray-900 flex items-center gap-2">
                                  <span aria-hidden="true">🐎</span>
                                  <span>
                                    {isMixed
                                      ? 'Animales a Recoger y Soltar y Guías Sanitarias'
                                      : requiresAnimals
                                      ? `Animales a ${activeTitular.faena === 'RECOGER' ? 'Recoger' : 'Soltar'} y Guías Sanitarias`
                                      : `Resumen de Faena (${activeTitular.faena})`}
                                  </span>
                                </h3>
                                <span className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                                  {activeTitular.nombreApellidos}
                                </span>
                              </div>

                              {!requiresAnimals ? (
                                <div className="p-5 bg-emerald-50/70 border border-emerald-200 rounded-xl flex items-center gap-3">
                                  <CheckCircle className="w-6 h-6 text-[#008744] shrink-0" aria-hidden="true" />
                                  <div>
                                    <p className="text-xs sm:text-sm font-bold text-emerald-950">
                                      La faena {activeTitular.faena} no requiere asociar animales ni guías sanitarias.
                                    </p>
                                    <p className="text-xs text-emerald-800 mt-0.5">
                                      Los datos de este vehículo están listos. Puedes añadir otro vehículo o guardar/enviar la solicitud.
                                    </p>
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-4">
                                  <div
                                    className={
                                      isMixed
                                        ? 'p-3.5 sm:p-4 rounded-xl border border-amber-200 bg-amber-50/30 space-y-4'
                                        : 'space-y-4'
                                    }
                                  >
                                    {isMixed && (
                                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 pb-2">
                                        <h4 className="text-xs sm:text-sm font-black text-amber-950 uppercase tracking-wide">
                                          1. Animales a Recoger (Salida)
                                        </h4>
                                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                                          {recogerAnimales.length} seleccionado(s)
                                        </span>
                                      </div>
                                    )}

                                  {/* Equinos sugeridos automáticamente del Titular */}
                                  <div className="space-y-2">
                                    <p className="text-xs font-bold text-gray-700">
                                      {isMixed
                                        ? `Animales censados de ${activeTitular.nombreApellidos} (marca los que va a RECOGER):`
                                        : `Animales censados de ${activeTitular.nombreApellidos} (marca al menos 1 si la faena es ${activeTitular.faena}):`}
                                    </p>

                                    {titularOwnEquinos.length === 0 ? (
                                      <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-500 italic">
                                        Este titular no tiene animales censados disponibles en esta campaña (o ya están añadidos). Usa la opción inferior para buscar otro animal o dar de alta uno manual.
                                      </div>
                                    ) : (() => {
                                      const ownQ = ownAnimalSearchQuery.trim().toLowerCase();
                                      const filteredOwnAnimals = ownQ
                                        ? titularOwnEquinos.filter(
                                            (eq) =>
                                              (eq.plazaNumero || '').toLowerCase().includes(ownQ) ||
                                              (eq.identificacion1 || '').toLowerCase().includes(ownQ) ||
                                              (eq.nombreAnimal || '').toLowerCase().includes(ownQ)
                                          )
                                        : titularOwnEquinos;

                                      return (
                                        <div className="space-y-2.5">
                                          <div className="relative">
                                            <Search className="w-4 h-4 text-emerald-700 absolute left-3 top-2.5 pointer-events-none" aria-hidden="true" />
                                            <input
                                              type="text"
                                              id={`fld-${autofillNonce}-own-ani-s`}
                                              name={`fld-${autofillNonce}-own-ani-s`}
                                              autoComplete="one-time-code"
                                              data-lpignore="true"
                                              data-form-type="other"
                                              spellCheck={false}
                                              value={ownAnimalSearchQuery}
                                              onChange={(e) => setOwnAnimalSearchQuery(e.target.value)}
                                              placeholder="Buscar por Nº Plaza, Microchip/Crotal o Nombre..."
                                              className="w-full text-xs sm:text-sm pl-9 pr-9 py-2 bg-white border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                            />
                                            {ownAnimalSearchQuery && (
                                              <button
                                                type="button"
                                                onClick={() => setOwnAnimalSearchQuery('')}
                                                aria-label="Limpiar búsqueda de animales"
                                                className="absolute right-2.5 top-2 p-1 text-gray-400 hover:text-gray-700 rounded-md cursor-pointer"
                                              >
                                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                                              </button>
                                            )}
                                          </div>

                                          {filteredOwnAnimals.length === 0 ? (
                                            <p className="text-xs text-gray-500 italic p-3 bg-gray-50 border border-gray-200 rounded-xl">
                                              No hay animales del titular que coincidan con &quot;{ownAnimalSearchQuery}&quot;.
                                            </p>
                                          ) : (
                                            <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                                              {filteredOwnAnimals.map((eq) => {
                                                const selectedEntry = baseAnimalsForRecogerSection.find(
                                                  (a) =>
                                                    a.animalId === eq.id ||
                                                    (!a.esManual &&
                                                      a.plazaNumero &&
                                                      normalizeText(a.plazaNumero) === normalizeText(eq.plazaNumero))
                                                );
                                                const isChecked = Boolean(selectedEntry);

                                                return (
                                                  <div
                                                    key={eq.id}
                                                    className={`p-3 rounded-xl border transition flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                                                      isChecked
                                                        ? isMixed
                                                          ? 'bg-amber-50/70 border-amber-300'
                                                          : 'bg-emerald-50/60 border-emerald-300'
                                                        : 'bg-white border-gray-200 hover:bg-gray-50'
                                                    }`}
                                                  >
                                                    <label className={`flex items-center gap-3 min-w-0 ${readOnly ? '' : 'cursor-pointer'}`}>
                                                      <input
                                                        type="checkbox"
                                                        disabled={readOnly}
                                                        checked={isChecked}
                                                        onChange={() => {
                                                          if (isChecked && selectedEntry) {
                                                            void handleRemoveAnimal(activeTitular.id, selectedEntry.id);
                                                          } else {
                                                            handleAddAnimalToPersona(
                                                              activeTitular.id,
                                                              eq,
                                                              primaryTargetFaena
                                                            );
                                                          }
                                                        }}
                                                        className="w-4 h-4 rounded text-[#008744] border-gray-300 focus:ring-emerald-500"
                                                      />
                                                      <div className="min-w-0">
                                                        <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                                                          {eq.tipo === 'BOVINO' ? '🐂 ' : '🐎 '}
                                                          {eq.nombreAnimal || 'Sin nombre'} · Plaza {eq.plazaNumero}
                                                        </p>
                                                        <p className="text-[11px] text-gray-500 font-mono">
                                                          {eq.tipo === 'BOVINO' ? 'Crotal' : 'Chip'} {eq.identificacion1 || '—'}
                                                        </p>
                                                      </div>
                                                    </label>

                                                    {isChecked && selectedEntry && renderGuiaActions(selectedEntry)}
                                                  </div>
                                                );
                                              })}
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })()}
                                  </div>

                                  {/* Otros Equinos o Manuales ya añadidos */}
                                  {extraSelectedAnimals.length > 0 && (
                                    <div className="space-y-2 pt-2 border-t border-gray-100">
                                      <p className="text-xs font-bold text-gray-700">
                                        {isMixed
                                          ? `Otros animales añadidos a RECOGER (${extraSelectedAnimals.length}):`
                                          : `Otros equinos añadidos a este vehículo (${extraSelectedAnimals.length}):`}
                                      </p>
                                      <div className="space-y-2">
                                        {extraSelectedAnimals.map((ani) => (
                                          <div
                                            key={ani.id}
                                            className={`p-3 border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                                              isMixed
                                                ? 'bg-amber-50/60 border-amber-200'
                                                : 'bg-emerald-50/50 border-emerald-200'
                                            }`}
                                          >
                                            <div className="min-w-0">
                                              <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                                                {ani.nombreAnimal || 'Equino'} · Plaza {ani.plazaNumero}
                                                {ani.propietarioNombre ? ` (${ani.propietarioNombre})` : ''}
                                              </p>
                                              <p className="text-[11px] text-gray-500 font-mono">
                                                Chip {ani.identificacionChip}
                                              </p>
                                            </div>

                                            <div className="flex items-center gap-2 shrink-0">
                                              {renderGuiaActions(ani)}
                                              {!readOnly && (
                                                <button
                                                  type="button"
                                                  onClick={() => handleRemoveAnimal(activeTitular.id, ani.id)}
                                                  className="p-1.5 text-gray-400 hover:text-rose-600 rounded-lg transition cursor-pointer"
                                                  title="Quitar equino"
                                                >
                                                  <X className="w-4 h-4" aria-hidden="true" />
                                                </button>
                                              )}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}

                                  {/* Enlace para añadir animal de otro propietario o no censado */}
                                  {!readOnly && (
                                    <div className="pt-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setShowOtherEquinos((prev) => !prev);
                                          setAnimalSearchQuery('');
                                        }}
                                        className="text-xs font-bold text-[#008744] hover:text-emerald-900 inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>
                                          {showOtherEquinos
                                            ? 'Ocultar buscador de otros equinos'
                                            : isMixed
                                            ? 'Añadir otro animal o no censado a RECOGER'
                                            : 'Añadir equino de otro propietario o no censado'}
                                        </span>
                                      </button>

                                      {showOtherEquinos && (
                                        <div className="mt-2.5 p-3.5 bg-gray-50 border border-gray-200 rounded-xl space-y-3">
                                          <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="text-xs font-bold text-gray-800">
                                              {isMixed
                                                ? 'Buscar en todo el censo para RECOGER'
                                                : 'Buscar en todo el censo equino'}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => setShowManualEquinoForm((prev) => !prev)}
                                              className="text-xs font-bold text-gray-700 hover:text-gray-900 bg-white border border-gray-300 px-2.5 py-1 rounded-lg transition cursor-pointer"
                                            >
                                              {showManualEquinoForm ? 'Cerrar alta manual' : '+ Equino no censado'}
                                            </button>
                                          </div>

                                          {showManualEquinoForm ? (
                                            <div className="p-3 bg-white border border-emerald-200 rounded-xl grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                                              <div className="sm:col-span-4">
                                                <label className="block text-[11px] font-bold text-gray-600 mb-1">
                                                  Nº Plaza (ej. HI999)
                                                </label>
                                                <input
                                                  type="text"
                                                  value={manualEquinoPlaza}
                                                  onChange={(e) => setManualEquinoPlaza(e.target.value.toUpperCase())}
                                                  placeholder="HI999"
                                                  className="w-full text-xs px-2.5 py-1.5 border border-gray-300 rounded-lg uppercase placeholder:normal-case"
                                                />
                                              </div>
                                              <div className="sm:col-span-5">
                                                <label className="block text-[11px] font-bold text-gray-600 mb-1">
                                                  Microchip (15 dígitos)
                                                </label>
                                                <input
                                                  type="text"
                                                  value={manualEquinoChip}
                                                  onChange={(e) => setManualEquinoChip(e.target.value.toUpperCase())}
                                                  placeholder="981000..."
                                                  className="w-full text-xs px-2.5 py-1.5 border border-gray-300 rounded-lg font-mono uppercase placeholder:normal-case"
                                                />
                                              </div>
                                              <div className="sm:col-span-3">
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    handleAddManualAnimal(activeTitular.id, primaryTargetFaena)
                                                  }
                                                  className="w-full py-1.5 px-3 bg-[#008744] hover:bg-[#00743a] text-white text-xs font-bold rounded-lg transition cursor-pointer"
                                                >
                                                  {isMixed ? 'Añadir a Recoger' : 'Añadir Animal'}
                                                </button>
                                              </div>
                                            </div>
                                          ) : (
                                            <>
                                              <div className="relative">
                                                <Search className="w-4 h-4 text-emerald-700 absolute left-3 top-2" aria-hidden="true" />
                                                <input
                                                  type="text"
                                                  id={`fld-${autofillNonce}-ani-s`}
                                                  name={`fld-${autofillNonce}-ani-s`}
                                                  autoComplete="one-time-code"
                                                  data-lpignore="true"
                                                  data-form-type="other"
                                                  spellCheck={false}
                                                  value={animalSearchQuery}
                                                  onChange={(e) => setAnimalSearchQuery(e.target.value)}
                                                  placeholder="Buscar por Plaza (HIxxx), Microchip, Nombre o Propietario..."
                                                  className="w-full text-xs pl-9 pr-3 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-600"
                                                />
                                              </div>

                                              {filteredEquinos.length > 0 ? (
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto">
                                                  {filteredEquinos.map((eq) => (
                                                    <button
                                                      key={eq.id}
                                                      type="button"
                                                      onClick={() =>
                                                        handleAddAnimalToPersona(
                                                          activeTitular.id,
                                                          eq,
                                                          primaryTargetFaena
                                                        )
                                                      }
                                                      className="p-2 bg-white hover:bg-emerald-50 border border-gray-200 hover:border-emerald-300 rounded-lg text-left transition flex items-center justify-between cursor-pointer"
                                                    >
                                                      <div className="min-w-0">
                                                        <p className="text-xs font-bold text-gray-900 truncate">
                                                          {eq.plazaNumero} · {eq.nombreAnimal || 'Sin nombre'}
                                                        </p>
                                                        <p className="text-[10px] text-gray-500 font-mono truncate">
                                                          {eq.identificacion1} · {eq.propietario}
                                                        </p>
                                                      </div>
                                                      <Plus className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                                                    </button>
                                                  ))}
                                                </div>
                                              ) : (
                                                <p className="text-xs text-gray-500 italic">
                                                  No hay equinos disponibles con ese criterio.
                                                </p>
                                              )}
                                            </>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                  </div>

                                  {isMixed && (
                                    <div className="p-3.5 sm:p-4 rounded-xl border border-emerald-200 bg-emerald-50/30 space-y-3.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200/80 pb-2">
                                        <h4 className="text-xs sm:text-sm font-black text-emerald-950 uppercase tracking-wide">
                                          2. Animales a Soltar (Entrada)
                                        </h4>
                                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300">
                                          {soltarAnimales.length} añadido(s)
                                        </span>
                                      </div>

                                      {soltarAnimales.length > 0 && (
                                        <div className="space-y-2">
                                          {soltarAnimales.map((ani) => (
                                            <div
                                              key={ani.id}
                                              className="p-3 bg-white border border-emerald-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                                            >
                                              <div className="min-w-0">
                                                <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                                                  {ani.nombreAnimal || 'Equino'} · Plaza {ani.plazaNumero}
                                                  {ani.propietarioNombre ? ` (${ani.propietarioNombre})` : ''}
                                                </p>
                                                <p className="text-[11px] text-gray-500 font-mono">
                                                  Chip/Crotal {ani.identificacionChip}
                                                </p>
                                              </div>

                                              <div className="flex items-center gap-2 shrink-0">
                                                {renderGuiaActions(ani)}
                                                {!readOnly && (
                                                  <button
                                                    type="button"
                                                    onClick={() => handleRemoveAnimal(activeTitular.id, ani.id)}
                                                    className="p-1.5 text-gray-400 hover:text-rose-600 rounded-lg transition cursor-pointer"
                                                    title="Quitar animal a soltar"
                                                  >
                                                    <X className="w-4 h-4" aria-hidden="true" />
                                                  </button>
                                                )}
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      )}

                                      {!readOnly && (
                                        <div className="space-y-3">
                                          <div className="p-3 bg-white border border-emerald-200 rounded-xl space-y-2.5">
                                            {uniqueRecogerPlazas.length > 0 && (
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="text-[11px] font-bold text-gray-600">
                                                  Sustitución rápida:
                                                </span>
                                                {uniqueRecogerPlazas.map((plazaCode) => {
                                                  const isSelectedPlaza =
                                                    soltarManualPlaza.trim().toUpperCase() === plazaCode;
                                                  return (
                                                    <button
                                                      key={plazaCode}
                                                      type="button"
                                                      onClick={() => setSoltarManualPlaza(plazaCode)}
                                                      className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                                                        isSelectedPlaza
                                                          ? 'bg-emerald-700 text-white border-emerald-700'
                                                          : 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                                                      }`}
                                                    >
                                                      Usar misma plaza: {plazaCode}
                                                    </button>
                                                  );
                                                })}
                                              </div>
                                            )}

                                            {(() => {
                                              const targetCamp = remesa?.campana || activeCampaign;
                                              const soltarPlazaTrimmed = soltarManualPlaza.trim().toUpperCase();
                                              const hasPlazaNumber = /\d/.test(soltarPlazaTrimmed);
                                              const existsInCampaign = hasPlazaNumber
                                                ? plazaExistsInCampaign(soltarPlazaTrimmed)
                                                : false;
                                              const isSubstitutionPlaza =
                                                existsInCampaign &&
                                                uniqueRecogerPlazas.includes(soltarPlazaTrimmed);
                                              const soltarPlazaConflict = existsInCampaign
                                                ? findOccupiedPlazaConflict(
                                                    activeTitular,
                                                    soltarPlazaTrimmed,
                                                    null
                                                  )
                                                : null;
                                              const isMissingInCampaign =
                                                hasPlazaNumber && !existsInCampaign;
                                              const isSoltarPlazaValid =
                                                existsInCampaign && !soltarPlazaConflict;
                                              const isChipLocked = !isSoltarPlazaValid;
                                              const canSubmitSoltar =
                                                isSoltarPlazaValid &&
                                                Boolean(soltarManualChip.trim());

                                              return (
                                                <>
                                                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                                                    <div className="sm:col-span-4">
                                                      <label className="block text-[11px] font-bold text-gray-600 mb-1">
                                                        Nº Plaza destino (ej. HI079)
                                                      </label>
                                                      <input
                                                        type="text"
                                                        value={soltarManualPlaza}
                                                        onChange={(e) =>
                                                          setSoltarManualPlaza(
                                                            e.target.value.toUpperCase()
                                                          )
                                                        }
                                                        placeholder="HI079"
                                                        className={`w-full text-xs px-2.5 py-1.5 border rounded-lg uppercase placeholder:normal-case focus:ring-2 focus:outline-none ${
                                                          soltarPlazaConflict || isMissingInCampaign
                                                            ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:ring-rose-500'
                                                            : isSoltarPlazaValid
                                                            ? 'border-emerald-400 bg-emerald-50/30 focus:ring-emerald-600'
                                                            : 'border-gray-300 focus:ring-emerald-600'
                                                        }`}
                                                      />
                                                    </div>
                                                    <div className="sm:col-span-5">
                                                      <label
                                                        className={`block text-[11px] font-bold mb-1 ${
                                                          isChipLocked
                                                            ? 'text-gray-400'
                                                            : 'text-gray-600'
                                                        }`}
                                                      >
                                                        Microchip / Crotal del animal a soltar
                                                      </label>
                                                      <input
                                                        type="text"
                                                        disabled={isChipLocked}
                                                        value={soltarManualChip}
                                                        onChange={(e) =>
                                                          setSoltarManualChip(
                                                            e.target.value.toUpperCase()
                                                          )
                                                        }
                                                        placeholder={
                                                          isChipLocked
                                                            ? 'Indica una plaza válida primero...'
                                                            : '724010...'
                                                        }
                                                        className={`w-full text-xs px-2.5 py-1.5 border rounded-lg font-mono uppercase placeholder:normal-case focus:ring-2 focus:ring-emerald-600 focus:outline-none ${
                                                          isChipLocked
                                                            ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed'
                                                            : 'bg-white border-gray-300'
                                                        }`}
                                                      />
                                                    </div>
                                                    <div className="sm:col-span-3">
                                                      <button
                                                        type="button"
                                                        disabled={!canSubmitSoltar}
                                                        onClick={() =>
                                                          handleAddManualAnimal(
                                                            activeTitular.id,
                                                            'SOLTAR',
                                                            { fromSoltarForm: true }
                                                          )
                                                        }
                                                        className="w-full py-1.5 px-3 bg-[#008744] hover:bg-[#00743a] disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg transition cursor-pointer"
                                                      >
                                                        Añadir a Soltar
                                                      </button>
                                                    </div>
                                                  </div>

                                                  {isMissingInCampaign ? (
                                                    <p className="text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                                                      <AlertCircle
                                                        className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5"
                                                        aria-hidden="true"
                                                      />
                                                      <span>
                                                        La plaza <strong>{soltarPlazaTrimmed}</strong> no existe en la campaña <strong>{targetCamp}</strong>.
                                                      </span>
                                                    </p>
                                                  ) : soltarPlazaConflict ? (
                                                    <p className="text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                                                      <AlertCircle
                                                        className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5"
                                                        aria-hidden="true"
                                                      />
                                                      <span>
                                                        Plaza <strong>{soltarPlazaTrimmed}</strong> ocupada por{' '}
                                                        <strong>
                                                          {soltarPlazaConflict.nombreAnimal?.trim() ||
                                                            'Sin nombre'}
                                                        </strong>{' '}
                                                        ({soltarPlazaConflict.identificacion1 || 'sin chip'},
                                                        titular:{' '}
                                                        {soltarPlazaConflict.propietario?.trim() ||
                                                          'sin titular'}
                                                        ). Solo se permite si se recoge en esta misma entrada.
                                                      </span>
                                                    </p>
                                                  ) : isSoltarPlazaValid ? (
                                                    <p className="text-[11px] font-semibold text-emerald-800 flex items-center gap-1.5">
                                                      <CheckCircle
                                                        className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                                                        aria-hidden="true"
                                                      />
                                                      <span>
                                                        Plaza <strong>{soltarPlazaTrimmed}</strong>{' '}
                                                        {isSubstitutionPlaza
                                                          ? 'válida (sustitución en la misma plaza). Ya puedes introducir el microchip.'
                                                          : 'disponible en la campaña. Ya puedes introducir el microchip.'}
                                                      </span>
                                                    </p>
                                                  ) : (
                                                    <p className="text-[11px] text-gray-500">
                                                      Introduce primero una plaza libre de la campaña o pulsa «Usar misma plaza» para desbloquear el campo microchip.
                                                    </p>
                                                  )}
                                                </>
                                              );
                                            })()}
                                          </div>

                                          <div>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setShowSoltarCensusSearch((prev) => !prev);
                                                setSoltarAnimalSearchQuery('');
                                              }}
                                              className="text-xs font-bold text-[#008744] hover:text-emerald-900 inline-flex items-center gap-1 cursor-pointer"
                                            >
                                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                              <span>
                                                {showSoltarCensusSearch
                                                  ? 'Ocultar buscador del censo para soltar'
                                                  : 'Buscar animal ya censado para soltar'}
                                              </span>
                                            </button>

                                            {showSoltarCensusSearch && (
                                              <div className="mt-2 p-3 bg-white border border-emerald-200 rounded-xl space-y-2.5">
                                                <div className="relative">
                                                  <Search
                                                    className="w-4 h-4 text-emerald-700 absolute left-3 top-2"
                                                    aria-hidden="true"
                                                  />
                                                  <input
                                                    type="text"
                                                    id={`fld-${autofillNonce}-soltar-ani-s`}
                                                    name={`fld-${autofillNonce}-soltar-ani-s`}
                                                    autoComplete="one-time-code"
                                                    data-lpignore="true"
                                                    data-form-type="other"
                                                    spellCheck={false}
                                                    value={soltarAnimalSearchQuery}
                                                    onChange={(e) => setSoltarAnimalSearchQuery(e.target.value)}
                                                    placeholder="Buscar por Plaza, Microchip/Crotal, Nombre o Propietario..."
                                                    className="w-full text-xs pl-9 pr-3 py-1.5 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-600"
                                                  />
                                                </div>

                                                {filteredSoltarEquinos.length > 0 ? (
                                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto">
                                                    {filteredSoltarEquinos.map((eq) => (
                                                      <button
                                                        key={eq.id}
                                                        type="button"
                                                        onClick={() =>
                                                          handleAddAnimalToPersona(
                                                            activeTitular.id,
                                                            eq,
                                                            'SOLTAR'
                                                          )
                                                        }
                                                        className="p-2 bg-gray-50 hover:bg-emerald-50 border border-gray-200 hover:border-emerald-300 rounded-lg text-left transition flex items-center justify-between cursor-pointer"
                                                      >
                                                        <div className="min-w-0">
                                                          <p className="text-xs font-bold text-gray-900 truncate">
                                                            {eq.plazaNumero} · {eq.nombreAnimal || 'Sin nombre'}
                                                          </p>
                                                          <p className="text-[10px] text-gray-500 font-mono truncate">
                                                            {eq.identificacion1} · {eq.propietario}
                                                          </p>
                                                        </div>
                                                        <Plus
                                                          className="w-4 h-4 text-emerald-700 shrink-0"
                                                          aria-hidden="true"
                                                        />
                                                      </button>
                                                    ))}
                                                  </div>
                                                ) : (
                                                  <p className="text-xs text-gray-500 italic">
                                                    No hay animales disponibles con ese criterio.
                                                  </p>
                                                )}
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Navegación Paso 4 */}
                              <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
                                <button
                                  type="button"
                                  onClick={() => handleGoToStep(3)}
                                  className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs sm:text-sm font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                                >
                                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                                  <span>Anterior</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setActiveTab('PREVIEW')}
                                  className="px-4 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-xs sm:text-sm font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Eye className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                                  <span>Ver Vista Oficial XLSX</span>
                                </button>
                              </div>
                            </div>

                            {/* Botón Secundario para Añadir Otro Vehículo al Día */}
                            {!readOnly && (
                              <button
                                type="button"
                                onClick={() => handleAddTitular(currentDay, true)}
                                className="w-full py-2.5 bg-gray-50 hover:bg-emerald-50 text-emerald-800 border border-dashed border-gray-300 hover:border-emerald-400 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Plus className="w-4 h-4" aria-hidden="true" />
                                <span>Añadir otro vehículo a {currentDay?.label}</span>
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </>
                  )}
                </div>
              )}
            </>
          ) : (
            /* Vista Previa Oficial XLSX */
            <div className="space-y-4">
              {cleanedPersonasForPreview.some((p) => {
                if (!p.esTitular || !requiresAnimalsFaena(p.faena)) return false;
                if (isMixedFaena(p.faena)) {
                  const { recoger, soltar } = getPersonaAnimalesByFaena(p);
                  return recoger.length === 0 || soltar.length === 0;
                }
                return !p.animales || p.animales.length === 0;
              }) && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    Hay titulares con faena SOLTAR, RECOGER o RECOGER Y SOLTAR sin todos los animales asignados. Completa el Paso 4 para que aparezca el conteo y sus plazas/chips antes de guardar o descargar.
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-gray-800">
                    Previsualización Exacta del Documento Oficial (.XLSX)
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadOds}
                  className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-lg transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar .XLSX</span>
                </button>
              </div>

              {/* Tabla estética idéntica al XLSX oficial */}
              <div className="border-2 border-gray-800 rounded-xl overflow-hidden shadow-xs bg-white">
                {/* Cabecera del Documento */}
                <div className="pt-2.5 pb-1 text-center bg-white">
                  <span className="font-bold underline text-xs sm:text-sm text-gray-900 tracking-wide uppercase">
                    AYUNTAMIENTO DE HINOJOS
                  </span>
                </div>
                <div className="bg-[#FF8000] px-3 py-1.5 text-center border-y border-gray-800 mx-4 mb-2">
                  <span className="font-bold text-xs sm:text-sm text-gray-900 tracking-wide uppercase">
                    {formData.tituloOficial || 'PERMISOS DE ENTRADA DE GANADEROS A LA MARISMA DE HINOJOS'}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-center border-collapse">
                    <thead className="bg-[#FF8000] text-gray-900 font-bold border-y-2 border-gray-800 text-[11px]">
                      <tr>
                        <th className="p-2 border-r-2 border-gray-800 underline">DIA ENTRADA</th>
                        <th className="p-2 border-r-2 border-gray-800 underline">DNI</th>
                        <th className="p-2 border-r-2 border-gray-800 underline">NOMBRE Y APELLIDOS</th>
                        <th className="p-2 border-r-2 border-gray-800 underline">FAENA</th>
                        <th className="p-2 border-r-2 border-gray-800 underline">PLAZA/S</th>
                        <th className="p-2 border-r-2 border-gray-800 underline">MICROCHIP/CROTAL</th>
                        <th className="p-2 border-r-2 border-gray-800 underline">FINCA</th>
                        <th className="p-2 underline">OBSERVACIONES</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const dayGroups = activeDays.length > 0
                          ? activeDays.map((d) => ({
                              key: d.fecha,
                              diaLabel: d.diaSemana,
                              personas: cleanedPersonasForPreview.filter((p) => p.fecha === d.fecha),
                            }))
                          : [{ key: 'ALL', diaLabel: '', personas: cleanedPersonasForPreview }];

                        const rows: React.ReactNode[] = [];
                        dayGroups.forEach((group, gIdx) => {
                          const totalSlots = Math.max(7, group.personas.length);
                          for (let i = 0; i < totalSlots; i++) {
                            const p = group.personas[i];
                            const isDayDivider = gIdx > 0 && i === 0;
                            const ownerDni = p?.ownerId
                              ? owners.find((o) => o.id === p.ownerId)?.dniCif || ''
                              : '';
                            const dniStr = p ? (p.dni || ownerDni).toUpperCase() : '';
                            const nombreStr = p ? (p.nombreApellidos || '').toUpperCase() : '';
                            const faenaStr = p ? formatFaenaXlsx(p) : '';
                            const plazasStr = p ? formatPlazasXlsx(p) : '';
                            const chipsStr = p ? formatChipsXlsx(p) : '';
                            const rawMat = p ? (p.matriculas || '').trim().toUpperCase() : '';
                            const matFormatted = rawMat
                              ? rawMat.startsWith('MATRICULA')
                                ? rawMat
                                : `MATRICULAS: ${rawMat}`
                              : '';
                            const obsStr =
                              p && p.esTitular
                                ? [matFormatted, (p.observacionesRaw || '').trim().toUpperCase()]
                                    .filter(Boolean)
                                    .join(' · ')
                                : '';

                            rows.push(
                              <tr
                                key={`${group.key}-${i}`}
                                className={`hover:bg-gray-50/80 ${isDayDivider ? 'border-t-2 border-gray-500' : 'border-t border-gray-200'}`}
                              >
                                <td className="p-2 border-r-2 border-gray-800">{group.diaLabel}</td>
                                <td className="p-2 border-r-2 border-gray-800 font-mono text-[11px]">{dniStr}</td>
                                <td className="p-2 border-r-2 border-gray-800 font-medium">{nombreStr}</td>
                                <td className="p-2 border-r-2 border-gray-800 font-medium whitespace-pre-line align-middle">{faenaStr}</td>
                                <td className="p-2 border-r-2 border-gray-800 font-mono text-[11px] whitespace-pre-line align-middle">{plazasStr}</td>
                                <td className="p-2 border-r-2 border-gray-800 font-mono text-[11px] whitespace-pre-line align-middle">{chipsStr}</td>
                                <td className="p-2 border-r-2 border-gray-800">MARISMA DE HINOJOS</td>
                                <td className="p-2 text-center font-bold text-[11px] text-gray-800">{obsStr}</td>
                              </tr>
                            );
                          }
                        });
                        return rows;
                      })()}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Pie de Acciones */}
        <div className="bg-gray-50 border-t border-gray-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500 font-medium">
              Total autorizaciones: <strong>{cleanedPersonasForPreview.length}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2">
            {readOnly && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Volver a la Consulta</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDownloadOds}
              disabled={isSaving || isSending || Boolean(uploadingAnimalId)}
              className="px-3.5 py-2 bg-white hover:bg-gray-100 text-gray-700 border border-gray-300 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-gray-600" />
              <span>Descargar .XLSX</span>
            </button>

            {!readOnly && (
              <button
                type="button"
                onClick={() => handleSave(false)}
                disabled={
                  isSaving ||
                  isSending ||
                  Boolean(uploadingAnimalId) ||
                  formData.estado === 'ENVIANDO' ||
                  Boolean(dateConflictInfo.sentConflict)
                }
                className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>{formData.estado === 'ENVIADO' ? 'Guardar Cambios' : 'Guardar Borrador'}</span>
              </button>
            )}

            {!readOnly && (formData.estado === 'BORRADOR' || hasChangesAfterSent(formData)) && (
              <button
                type="button"
                onClick={handleMarkManualSent}
                disabled={
                  isSaving ||
                  isSending ||
                  Boolean(uploadingAnimalId) ||
                  Boolean(dateConflictInfo.sentConflict)
                }
                className="px-3.5 py-2 bg-amber-50 hover:bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                title={
                  hasChangesAfterSent(formData)
                    ? 'Confirmar cambios manualmente sin enviar correo (comunicación telefónica o presencial)'
                    : 'Marcar solicitud formalmente como ENVIADA (sin enviar correo)'
                }
              >
                <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                <span>{hasChangesAfterSent(formData) ? 'Confirmar Cambios Manual' : 'Marcar como Enviado'}</span>
              </button>
            )}

            {!readOnly && (
              <button
                type="button"
                onClick={handleSendEmail}
                disabled={
                  isSaving ||
                  sendingModalData.isOpen ||
                  Boolean(uploadingAnimalId) ||
                  formData.estado === 'ENVIANDO' ||
                  Boolean(dateConflictInfo.sentConflict)
                }
                className={`px-5 py-2 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-md disabled:opacity-50 disabled:cursor-not-allowed ${
                  hasChangesAfterSent(formData)
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {sendingModalData.isOpen || formData.estado === 'ENVIANDO' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Enviando a Doñana...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>
                      {formData.estado === 'ENVIADO'
                        ? hasChangesAfterSent(formData)
                          ? 'Reenviar Cambios por Correo'
                          : 'Reenviar por Correo a Doñana'
                        : 'Enviar por Correo a Doñana'}
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Modal oficial de envío de entradas */}
      <EnviandoEmailModal
        isOpen={sendingModalData.isOpen}
        status={sendingModalData.status}
        tituloOficial={sendingModalData.titulo}
        recipients={sendingModalData.recipients}
        bcc={sendingModalData.bcc}
        errorMessage={sendingModalData.errorMessage}
        onClose={() => {
          const wasSuccess = sendingModalData.status === 'success';
          const updated = sendingModalData.savedRemesa;
          setSendingModalData({ isOpen: false, status: 'sending', titulo: '' });
          if (wasSuccess && updated) {
            onSaved(updated);
            onClose();
          }
        }}
      />

      {/* Visor Oficial de Documentos */}
      <DocumentViewerModal
        isOpen={!!viewingDoc}
        onClose={() => setViewingDoc(null)}
        document={viewingDoc}
      />

      {/* Submodal Opción 1: Acompañante Manual (No censado) con DNI opcional */}
      {manualAcompModal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => setManualAcompModal(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-[#0b5333] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-emerald-200" aria-hidden="true" />
                <h3 className="text-sm sm:text-base font-bold">
                  Acompañante Manual (No censado)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setManualAcompModal(null)}
                className="p-1 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800 transition cursor-pointer"
                aria-label="Cerrar submodal de acompañante manual"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <span className="block text-xs font-bold text-gray-700 mb-1">
                  Nombre y Apellidos *
                </span>
                <input
                  type="text"
                  autoComplete="one-time-code"
                  data-lpignore="true"
                  data-form-type="other"
                  value={manualAcompModal.nombre}
                  onChange={(e) =>
                    setManualAcompModal((prev) =>
                      prev ? { ...prev, nombre: e.target.value.toUpperCase() } : null
                    )
                  }
                  className="w-full text-sm px-3.5 py-2 bg-gray-50 border border-gray-300 rounded-xl font-bold text-gray-900 uppercase focus:ring-2 focus:ring-emerald-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-bold text-gray-700 mb-1">
                  DNI / NIE (opcional)
                </span>
                <input
                  ref={manualAcompDniRef}
                  type="text"
                  autoComplete="one-time-code"
                  data-lpignore="true"
                  data-form-type="other"
                  value={manualAcompModal.dni}
                  onChange={(e) =>
                    setManualAcompModal((prev) =>
                      prev ? { ...prev, dni: e.target.value.toUpperCase() } : null
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && manualAcompModal.nombre.trim()) {
                      e.preventDefault();
                      const { titular, nombre, dni } = manualAcompModal;
                      setManualAcompModal(null);
                      handleAddAcompananteWithName(titular, nombre, undefined, dni);
                    }
                  }}
                  placeholder="EJ. 12345678A"
                  className="w-full text-sm px-3.5 py-2 bg-white border-2 border-emerald-500 rounded-xl font-mono font-semibold text-gray-900 uppercase placeholder:normal-case placeholder:font-normal placeholder:text-gray-400 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                />
                <p className="mt-1.5 text-[11px] text-gray-500">
                  Si no dispones del DNI puedes dejarlo en blanco.
                </p>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setManualAcompModal(null)}
                className="px-4 py-2 bg-white hover:bg-gray-100 text-gray-700 border border-gray-300 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!manualAcompModal.nombre.trim()}
                onClick={() => {
                  const { titular, nombre, dni } = manualAcompModal;
                  setManualAcompModal(null);
                  handleAddAcompananteWithName(titular, nombre, undefined, dni);
                }}
                className="px-4 py-2 bg-[#008744] hover:bg-[#00743a] text-white rounded-xl text-xs sm:text-sm font-bold transition shadow-xs disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>Confirmar y Añadir</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
