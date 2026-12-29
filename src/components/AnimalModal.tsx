import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Animal,
  AnimalType,
  Association,
  Owner,
  Rastra,
  AnimalDocument,
  Annotation,
  User,
  PresenceStatus,
  Movement,
  PigganAnimalRecord,
  PigganImportMeta,
  CampaignSaneamientosMap,
} from '../types/marisma';
import { apiClient } from '../services/apiClient';
import { ApiService } from '../services/apiService';
import { dialogService } from '../services/dialogService';
import { formatDateDDMMYYYY, formatDateDDMMYY } from '../utils/dateUtils';
import { acquireBodyScrollLock } from '../utils/scrollLock';
import { DocumentViewerModal, DocumentToView } from './DocumentViewerModal';
import { PigganSearchModal } from './PigganSearchModal';
import { PigganQuickOwnerModal } from './PigganQuickOwnerModal';
import {
  findCurrentCampaignAnimalByIdentifier,
  findCurrentCampaignPartialMatches,
  findHistoricalAnimalByIdentifier,
  findMatchingOwnerForPiggan,
  findPigganMatchByIdentifiers,
  findPigganPartialMatches,
  getCorePigganFields,
} from '../utils/pigganAutofill';
import { normalizeIdentifier, normalizeName } from '../utils/pigganComparison';
import {
  CAPAS_PELAJES,
  getNextPlazaNumber,
  parsePlazaCode,
  formatPlazaCode,
  toInputDate,
  fromInputDate,
} from '../constants/capas';
import {
  X,
  Save,
  Baby,
  FileText,
  MessageSquare,
  Upload,
  Trash2,
  Download,
  AlertCircle,
  AlertTriangle,
  Plus,
  Calendar,
  CheckCircle,
  Pencil,
  Check,
  UserCheck,
  Users,
  UserPlus,
  Eye,
  Lock,
  History,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  Link2,
  RotateCcw,
  FileSpreadsheet,
  Search,
  ClipboardCheck,
} from 'lucide-react';
import { OwnerSearchSelect } from './OwnerSearchSelect';
import { AnimalRastraTab } from './animalModal/AnimalRastraTab';
import { AnimalDocumentsTab } from './animalModal/AnimalDocumentsTab';
import { AnimalAnnotationsTab } from './animalModal/AnimalAnnotationsTab';
import { AnimalMovementsTab } from './animalModal/AnimalMovementsTab';

type AnimalModalTab = 'DATOS' | 'RASTRA' | 'DOCUMENTOS' | 'ANOTACIONES' | 'MOVIMIENTOS';

export interface PlazaPrefillData {
  plazaNumero: string;
  propietario: string;
  tipo: AnimalType;
  campana: string;
  replaceAnimalId?: string;
}

interface AnimalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (animal: Animal, replacePlazaId?: string) => void;
  onReservePlazas?: (payload: {
    campana: string;
    tipo: AnimalType;
    propietario: string;
    prefix: 'HI' | 'HIN';
    startNumber: number;
    count: number;
  }) => Promise<void>;
  initialAnimal?: Animal | null;
  plazaPrefill?: PlazaPrefillData | null;
  existingAnimals?: Animal[];
  defaultTipo: AnimalType;
  defaultCampana: string;
  campaignSaneamientos?: CampaignSaneamientosMap;
  owners: Owner[];
  associations?: Association[];
  currentUser: User;
  movements?: Movement[];
  initialTab?: AnimalModalTab;
  onRegisterMovement?: (animal: Animal) => void;
  onReoccupyPlaza?: (animal: Animal) => void;
  onUpdateMovement?: (movement: Movement) => Promise<void>;
  onDeleteMovement?: (movementId: string) => Promise<void>;
  onLinkDocumentToOthers?: (doc: AnimalDocument, ownerName: string, animalId: string) => void;
  onQuickCreateOwner?: (owner: Owner) => Promise<Owner>;
}

export const AnimalModal: React.FC<AnimalModalProps> = ({
  isOpen,
  onClose,
  onSave,
  onReservePlazas,
  initialAnimal,
  plazaPrefill = null,
  existingAnimals = [],
  defaultTipo,
  defaultCampana,
  campaignSaneamientos = {},
  owners,
  associations = [],
  currentUser,
  movements = [],
  initialTab = 'DATOS',
  onRegisterMovement,
  onReoccupyPlaza,
  onUpdateMovement,
  onDeleteMovement,
  onLinkDocumentToOthers,
  onQuickCreateOwner,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    return acquireBodyScrollLock();
  }, [isOpen]);

  const isEditing = !!initialAnimal;

  // Refs for calendar date pickers & autofocus
  const dateInputRef = useRef<HTMLInputElement>(null);
  const rastraDateInputRef = useRef<HTMLInputElement>(null);
  const identificacion1Ref = useRef<HTMLInputElement>(null);
  const rastraChipRef = useRef<HTMLInputElement>(null);
  const rastraExternalOwnerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen && !isEditing) {
      const timer = setTimeout(() => {
        identificacion1Ref.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen, isEditing]);

  // Reserve Mode State (solo disponible al crear desde + NUEVO ANIMAL)
  const [creationMode, setCreationMode] = useState<'ANIMAL' | 'RESERVE'>('ANIMAL');
  const [reserveOwner, setReserveOwner] = useState('');
  const [isReserveOwnerDropdownOpen, setIsReserveOwnerDropdownOpen] = useState(false);
  const [reserveCount, setReserveCount] = useState<number>(1);
  const [reserveStartNumber, setReserveStartNumber] = useState<number>(1);
  const [isReservingPlazas, setIsReservingPlazas] = useState(false);

  // Active Tab
  const [activeTab, setActiveTab] = useState<AnimalModalTab>(initialTab);

  // Movements editing state (only latest movement editable/deletable)
  const [editingMovementId, setEditingMovementId] = useState<string | null>(null);
  const [editMovDraft, setEditMovDraft] = useState<Movement | null>(null);
  const [isProcessingMovement, setIsProcessingMovement] = useState(false);

  const animalMovements = useMemo(() => {
    if (!initialAnimal) return [];
    const chip = (initialAnimal.identificacion1 || '').trim().toUpperCase();
    return movements
      .filter((m) => {
        if (m.animalId === initialAnimal.id) return true;
        if (chip && m.identificacion1 && m.identificacion1.trim().toUpperCase() === chip) return true;
        return false;
      })
      .sort((a, b) => {
        const dateA = new Date(a.fecha).getTime();
        const dateB = new Date(b.fecha).getTime();
        if (dateB !== dateA) return dateB - dateA;
        return (b.id || '').localeCompare(a.id || '');
      });
  }, [movements, initialAnimal]);

  // Animal Form State
  const [replacingPlazaId, setReplacingPlazaId] = useState<string | null>(
    plazaPrefill?.replaceAnimalId || null
  );
  const [tipo, setTipo] = useState<AnimalType>(
    initialAnimal?.tipo || plazaPrefill?.tipo || defaultTipo
  );
  const [campana, setCampana] = useState(
    initialAnimal?.campana || plazaPrefill?.campana || defaultCampana
  );
  const [plazaNumero, setPlazaNumero] = useState(
    initialAnimal?.plazaNumero ||
      plazaPrefill?.plazaNumero ||
      getNextPlazaNumber(
        existingAnimals,
        initialAnimal?.campana || plazaPrefill?.campana || defaultCampana,
        (initialAnimal?.tipo || plazaPrefill?.tipo || defaultTipo) === 'BOVINO' ? 'HIN' : 'HI'
      )
  );
  const [propietario, setPropietario] = useState(
    initialAnimal?.propietario || plazaPrefill?.propietario || ''
  );
  const [isOwnerDropdownOpen, setIsOwnerDropdownOpen] = useState(false);
  const uelnInputRef = useRef<HTMLInputElement>(null);
  const nombreAnimalInputRef = useRef<HTMLInputElement>(null);
  const [finca, setFinca] = useState(initialAnimal?.finca || 'HINOJOS');
  const [identificacion1, setIdentificacion1] = useState(initialAnimal?.identificacion1 || '');
  const [identificacion2, setIdentificacion2] = useState(initialAnimal?.identificacion2 || '');
  const [nombreAnimal, setNombreAnimal] = useState(initialAnimal?.nombreAnimal || '');
  const [sexo, setSexo] = useState<'H' | 'M'>(initialAnimal?.sexo || 'H');
  const [fechaNacimiento, setFechaNacimiento] = useState(initialAnimal?.fechaNacimiento || '');
  const [capa, setCapa] = useState(
    initialAnimal?.capa || (defaultTipo === 'BOVINO' ? 'OTRO' : 'CASTAÑO')
  );
  const [fechaUltimaRevision, setFechaUltimaRevision] = useState(initialAnimal?.fechaUltimaRevision || '');
  const [estadoPresencia, setEstadoPresencia] = useState<PresenceStatus>(
    initialAnimal?.estadoPresencia && initialAnimal.estadoPresencia !== 'PLAZA_VACANTE'
      ? initialAnimal.estadoPresencia
      : 'DENTRO'
  );
  const [saneamiento1, setSaneamiento1] = useState<boolean>(Boolean(initialAnimal?.saneamiento1));
  const [saneamiento2, setSaneamiento2] = useState<boolean>(Boolean(initialAnimal?.saneamiento2));

  // Rastra (Cría) State
  const [hasRastra, setHasRastra] = useState<boolean>(!!initialAnimal?.rastra);
  const [rastraPropietario, setRastraPropietario] = useState(initialAnimal?.rastra?.propietarioRastra || '');
  const [rastraOwnerMode, setRastraOwnerMode] = useState<'MISMO' | 'OTRO_CAMPANA' | 'EXTERNO'>('MISMO');
  const [showRastraOwnerPickerModal, setShowRastraOwnerPickerModal] = useState(false);
  const [rastraOwnerSearch, setRastraOwnerSearch] = useState('');

  useEffect(() => {
    if (isOpen && activeTab === 'RASTRA' && hasRastra) {
      const timer = setTimeout(() => {
        if (rastraOwnerMode === 'MISMO') {
          rastraChipRef.current?.focus();
        } else if (rastraOwnerMode === 'EXTERNO') {
          rastraExternalOwnerRef.current?.focus();
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen, activeTab, hasRastra, rastraOwnerMode]);
  const [rastraChip, setRastraChip] = useState(initialAnimal?.rastra?.rastrasChip || '');
  const [rastraUeln, setRastraUeln] = useState(initialAnimal?.rastra?.ueln || '');
  const [rastraNombre, setRastraNombre] = useState(initialAnimal?.rastra?.nombre || '');
  const [rastraSexo, setRastraSexo] = useState<'H' | 'M'>(initialAnimal?.rastra?.sexo || 'H');
  const [rastraFN, setRastraFN] = useState(initialAnimal?.rastra?.fechaNacimiento || '');
  const [rastraCapa, setRastraCapa] = useState(initialAnimal?.rastra?.capa || 'TORDO');
  const [rastraFechaEntrada, setRastraFechaEntrada] = useState(initialAnimal?.rastra?.fechaEntrada || '');
  const [rastraFechaSalida, setRastraFechaSalida] = useState(initialAnimal?.rastra?.fechaSalida || '');
  const [rastraObservaciones, setRastraObservaciones] = useState(initialAnimal?.rastra?.observaciones || '');

  // Documents State
  const [draftAnimalId, setDraftAnimalId] = useState<string>(
    initialAnimal?.id || `ani-${defaultTipo.toLowerCase()}-${Date.now()}`
  );
  const [documentos, setDocumentos] = useState<AnimalDocument[]>(initialAnimal?.documentos || []);
  const [newDocTipo, setNewDocTipo] = useState<AnimalDocument['tipo']>('PASAPORTE_DIE');
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [viewingDoc, setViewingDoc] = useState<DocumentToView | null>(null);
  const unsavedDocUrlsRef = useRef<Set<string>>(new Set());
  const initialSnapshotRef = useRef<{
    datos: string;
    rastra: string;
    documentos: string;
    anotaciones: string;
  } | null>(null);

  const isDocumentFromEntrada = (doc?: AnimalDocument | null): boolean => {
    if (!doc) return false;
    if (doc.id && doc.id.startsWith('guia-')) return true;
    if (doc.url) {
      const filename = doc.url.split('?')[0].split('/').pop() || '';
      if (filename.startsWith('guia_')) return true;
    }
    return false;
  };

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
    const snapshot = initialSnapshotRef.current;

    const currentDatos = JSON.stringify({
      tipo,
      campana,
      plazaNumero,
      propietario,
      finca,
      identificacion1,
      identificacion2,
      nombreAnimal,
      sexo,
      fechaNacimiento,
      capa,
      fechaUltimaRevision,
      estadoPresencia,
      saneamiento1,
      saneamiento2,
    });
    const currentRastra = JSON.stringify({
      hasRastra,
      rastraPropietario,
      rastraChip,
      rastraUeln,
      rastraNombre,
      rastraSexo,
      rastraFN,
      rastraCapa,
      rastraFechaEntrada,
      rastraFechaSalida,
      rastraObservaciones,
    });
    const currentDocs = JSON.stringify(documentos);
    const currentAnotaciones = JSON.stringify(anotaciones);

    const changes: string[] = [];
    if (snapshot) {
      if (currentDatos !== snapshot.datos) {
        changes.push('• Datos básicos del animal');
      }
      if (currentRastra !== snapshot.rastra) {
        changes.push('• Datos de la rastra / cría');
      }
      if (currentDocs !== snapshot.documentos || pendingUrls.length > 0) {
        const pendingNames = documentos
          .filter((d) => d.url && unsavedDocUrlsRef.current.has(d.url))
          .map((d) => d.nombre || 'Documento adjunto');
        if (pendingNames.length > 0) {
          changes.push(`• Documentos nuevos sin guardar (${pendingNames.join(', ')})`);
        } else {
          changes.push('• Documentos adjuntos del animal');
        }
      }
      if (currentAnotaciones !== snapshot.anotaciones || newNoteText.trim().length > 0 || editingNoteId !== null) {
        changes.push('• Anotaciones del cuaderno de campo');
      }
      if (editingMovementId !== null) {
        changes.push('• Edición de movimiento en curso');
      }
    }

    if (changes.length > 0) {
      const r2Note =
        pendingUrls.length > 0
          ? `\n\nAdemás, los archivos recién subidos se eliminarán automáticamente del almacenamiento.`
          : '';
      const confirmed = await dialogService.confirm({
        title: 'Cambios sin guardar',
        type: 'warning',
        message:
          `Tienes cambios pendientes sin guardar en las siguientes secciones:\n\n${changes.join('\n')}${r2Note}\n\n` +
          `Si cierras la ventana sin pulsar "Guardar", se perderán estos cambios. ¿Deseas cerrar igualmente?`,
        confirmText: 'Sí, cerrar y descartar',
        cancelText: 'Seguir editando',
      });
      if (!confirmed) return;
    }

    unsavedDocUrlsRef.current.clear();
    for (const url of pendingUrls) {
      const filename = url.split('?')[0].split('/').pop();
      if (filename) {
        void ApiService.deleteOrphanDocument(filename).catch(() => {});
      }
    }
    onClose();
  };

  // Annotations State
  const [anotaciones, setAnotaciones] = useState<Annotation[]>(initialAnimal?.anotaciones || []);
  const [newNoteText, setNewNoteText] = useState('');
  const [newNoteCategoria, setNewNoteCategoria] = useState<Annotation['categoria']>('REVISION');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');
  const [editingNoteCategoria, setEditingNoteCategoria] = useState<Annotation['categoria']>('REVISION');

  const lastOpenedKeyRef = useRef<string | null>(null);
  const lastAutoFilledPigganIdRef = useRef<string | null>(null);
  const lastAutoFilledOwnerRef = useRef<string>('');

  // PIGGAN Lookup State (solo en modo creación y para administradores)
  const canUsePigganLookup = !isEditing && currentUser.rol === 'ADMINISTRADOR';
  const [pigganMeta, setPigganMeta] = useState<
    Pick<PigganImportMeta, 'especie' | 'archivoNombre' | 'fechaImportacion' | 'fechaDocumento' | 'totalRegistros'> | null
  >(null);
  const [pigganRecords, setPigganRecords] = useState<PigganAnimalRecord[]>([]);
  const [isLoadingPiggan, setIsLoadingPiggan] = useState(false);
  const [pigganLoadError, setPigganLoadError] = useState('');
  const [isPigganSearchOpen, setIsPigganSearchOpen] = useState(false);
  const [isQuickOwnerOpen, setIsQuickOwnerOpen] = useState(false);
  const [quickOwnerSeed, setQuickOwnerSeed] = useState<{
    nombre: string;
    dniCif: string;
    historicalOwner: Owner | null;
  } | null>(null);

  useEffect(() => {
    if (!isOpen || !canUsePigganLookup) return;
    let cancelled = false;
    setIsLoadingPiggan(true);
    setPigganLoadError('');
    ApiService.getPigganLookupRecords(tipo)
      .then((res) => {
        if (cancelled) return;
        setPigganMeta(res.meta);
        setPigganRecords(res.animals || []);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setPigganLoadError(err?.message || 'Error al cargar registros de PIGGAN.');
        setPigganMeta(null);
        setPigganRecords([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingPiggan(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, canUsePigganLookup, tipo]);

  // Sync state whenever modal opens or initialAnimal changes
  useEffect(() => {
    if (!isOpen) {
      lastOpenedKeyRef.current = null;
      return;
    }
    if (isOpen) {
      unsavedDocUrlsRef.current.clear();
      setEditingNoteId(null);
      setEditingNoteText('');
      setEditingMovementId(null);
      setEditMovDraft(null);
      setIsProcessingMovement(false);
      setUploadError('');
      setIsUploadingDoc(false);
      if (initialAnimal) {
        setReplacingPlazaId(null);
        setDraftAnimalId(initialAnimal.id);
        setPlazaNumero(initialAnimal.plazaNumero);
        setTipo(initialAnimal.tipo);
        setCampana(initialAnimal.campana);
        setPropietario(initialAnimal.propietario);
        setFinca(initialAnimal.finca);
        setIdentificacion1(initialAnimal.identificacion1);
        setIdentificacion2(initialAnimal.identificacion2);
        setNombreAnimal(initialAnimal.nombreAnimal);
        setSexo(initialAnimal.sexo);
        setFechaNacimiento(initialAnimal.fechaNacimiento);
        setCapa(initialAnimal.capa || (initialAnimal.tipo === 'BOVINO' ? 'OTRO' : 'TORDO'));
        setFechaUltimaRevision(initialAnimal.fechaUltimaRevision || '');
        setEstadoPresencia(
          initialAnimal.estadoPresencia === 'PLAZA_VACANTE' ? 'DENTRO' : initialAnimal.estadoPresencia
        );
        setSaneamiento1(Boolean(initialAnimal.saneamiento1));
        setSaneamiento2(Boolean(initialAnimal.saneamiento2));
        setHasRastra(!!initialAnimal.rastra);
        setRastraPropietario(initialAnimal.rastra?.propietarioRastra || '');
        const rProp = (initialAnimal.rastra?.propietarioRastra || '').trim().toUpperCase();
        const mProp = (initialAnimal.propietario || '').trim().toUpperCase();
        if (!rProp || rProp === mProp) {
          setRastraOwnerMode('MISMO');
        } else if (owners.some((o) => (!o.campana || o.campana === initialAnimal.campana) && o.nombreCompleto.trim().toUpperCase() === rProp)) {
          setRastraOwnerMode('OTRO_CAMPANA');
        } else {
          setRastraOwnerMode('EXTERNO');
        }
        setRastraChip(initialAnimal.rastra?.rastrasChip || '');
        setRastraUeln(initialAnimal.rastra?.ueln || '');
        setRastraNombre(initialAnimal.rastra?.nombre || '');
        setRastraSexo(initialAnimal.rastra?.sexo || 'H');
        setRastraFN(initialAnimal.rastra?.fechaNacimiento || '');
        setRastraCapa(initialAnimal.rastra?.capa || 'TORDO');
        setRastraFechaEntrada(initialAnimal.rastra?.fechaEntrada || '');
        setRastraFechaSalida(initialAnimal.rastra?.fechaSalida || '');
        setRastraObservaciones(initialAnimal.rastra?.observaciones || '');
        setDocumentos(initialAnimal.documentos || []);
        setAnotaciones(initialAnimal.anotaciones || []);
        initialSnapshotRef.current = {
          datos: JSON.stringify({
            tipo: initialAnimal.tipo,
            campana: initialAnimal.campana,
            plazaNumero: initialAnimal.plazaNumero,
            propietario: initialAnimal.propietario,
            finca: initialAnimal.finca,
            identificacion1: initialAnimal.identificacion1,
            identificacion2: initialAnimal.identificacion2,
            nombreAnimal: initialAnimal.nombreAnimal,
            sexo: initialAnimal.sexo,
            fechaNacimiento: initialAnimal.fechaNacimiento,
            capa: initialAnimal.capa || (initialAnimal.tipo === 'BOVINO' ? 'OTRO' : 'TORDO'),
            fechaUltimaRevision: initialAnimal.fechaUltimaRevision || '',
            estadoPresencia:
              initialAnimal.estadoPresencia === 'PLAZA_VACANTE' ? 'DENTRO' : initialAnimal.estadoPresencia,
            saneamiento1: Boolean(initialAnimal.saneamiento1),
            saneamiento2: Boolean(initialAnimal.saneamiento2),
          }),
          rastra: JSON.stringify({
            hasRastra: !!initialAnimal.rastra,
            rastraPropietario: initialAnimal.rastra?.propietarioRastra || '',
            rastraChip: initialAnimal.rastra?.rastrasChip || '',
            rastraUeln: initialAnimal.rastra?.ueln || '',
            rastraNombre: initialAnimal.rastra?.nombre || '',
            rastraSexo: initialAnimal.rastra?.sexo || 'H',
            rastraFN: initialAnimal.rastra?.fechaNacimiento || '',
            rastraCapa: initialAnimal.rastra?.capa || 'TORDO',
            rastraFechaEntrada: initialAnimal.rastra?.fechaEntrada || '',
            rastraFechaSalida: initialAnimal.rastra?.fechaSalida || '',
            rastraObservaciones: initialAnimal.rastra?.observaciones || '',
          }),
          documentos: JSON.stringify(initialAnimal.documentos || []),
          anotaciones: JSON.stringify(initialAnimal.anotaciones || []),
        };
      } else {
        const targetTipo = plazaPrefill?.tipo || defaultTipo;
        const targetCampana = plazaPrefill?.campana || defaultCampana;
        setReplacingPlazaId(plazaPrefill?.replaceAnimalId || null);
        setDraftAnimalId(`ani-${targetTipo.toLowerCase()}-${Date.now()}`);
        const prefix = targetTipo === 'BOVINO' ? 'HIN' : 'HI';
        const nextCorrelative =
          plazaPrefill?.plazaNumero ||
          getNextPlazaNumber(existingAnimals, targetCampana, prefix);
        setPlazaNumero(nextCorrelative);
        setTipo(targetTipo);
        setCampana(targetCampana);
        setPropietario(plazaPrefill?.propietario || '');
        setFinca('HINOJOS');
        setIdentificacion1('');
        setIdentificacion2('');
        setNombreAnimal('');
        setSexo('H');
        setFechaNacimiento('');
        setCapa(targetTipo === 'BOVINO' ? 'OTRO' : 'CASTAÑO');
        setFechaUltimaRevision('');
        setEstadoPresencia('DENTRO');
        setSaneamiento1(false);
        setSaneamiento2(false);
        setHasRastra(false);
        setRastraPropietario('');
        setRastraOwnerMode('MISMO');
        setRastraChip('');
        setRastraUeln('');
        setRastraNombre('');
        setRastraSexo('H');
        setRastraFN('');
        setRastraCapa('TORDO');
        setRastraFechaEntrada('');
        setRastraFechaSalida('');
        setRastraObservaciones('');
        setDocumentos([]);
        setAnotaciones([]);
        initialSnapshotRef.current = {
          datos: JSON.stringify({
            tipo: targetTipo,
            campana: targetCampana,
            plazaNumero: nextCorrelative,
            propietario: plazaPrefill?.propietario || '',
            finca: 'HINOJOS',
            identificacion1: '',
            identificacion2: '',
            nombreAnimal: '',
            sexo: 'H',
            fechaNacimiento: '',
            capa: targetTipo === 'BOVINO' ? 'OTRO' : 'CASTAÑO',
            fechaUltimaRevision: '',
            estadoPresencia: 'DENTRO',
          }),
          rastra: JSON.stringify({
            hasRastra: false,
            rastraPropietario: '',
            rastraChip: '',
            rastraUeln: '',
            rastraNombre: '',
            rastraSexo: 'H',
            rastraFN: '',
            rastraCapa: 'TORDO',
            rastraFechaEntrada: '',
            rastraFechaSalida: '',
            rastraObservaciones: '',
          }),
          documentos: JSON.stringify([]),
          anotaciones: JSON.stringify([]),
        };
      }
      const openKey = `${initialAnimal?.id || plazaPrefill?.replaceAnimalId || 'new'}:${initialTab}`;
      if (lastOpenedKeyRef.current !== openKey) {
        lastOpenedKeyRef.current = openKey;
        setActiveTab(initialAnimal ? initialTab : 'DATOS');
      }
      setIsOwnerDropdownOpen(false);
      setIsReserveOwnerDropdownOpen(false);
      setIsReservingPlazas(false);
      setIsPigganSearchOpen(false);
      setIsQuickOwnerOpen(false);
      setQuickOwnerSeed(null);
      lastAutoFilledPigganIdRef.current = null;
      lastAutoFilledOwnerRef.current = '';
      setCreationMode('ANIMAL');
      setReserveOwner('');
      setReserveCount(1);
      const nextPrefPrefix = (initialAnimal?.tipo || plazaPrefill?.tipo || defaultTipo) === 'BOVINO' ? 'HIN' : 'HI';
      const nextStr = getNextPlazaNumber(existingAnimals, initialAnimal?.campana || plazaPrefill?.campana || defaultCampana, nextPrefPrefix);
      const parsedNext = parsePlazaCode(nextStr);
      setReserveStartNumber(parsedNext?.num || 1);
    }
  }, [isOpen, initialAnimal, plazaPrefill, existingAnimals, defaultTipo, defaultCampana, initialTab]);

  // Filtrar propietarios estrictamente por la campaña del animal para evitar duplicados del histórico
  const campaignOwners = useMemo(() => {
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

  const cleanId1 = (identificacion1 || '').trim().toUpperCase();
  const isChipValid = cleanId1.length >= 4;

  // Duplicado en la campaña activa actual
  const duplicateAnimalInCurrentCampaign = useMemo(
    () => findCurrentCampaignAnimalByIdentifier(existingAnimals, campana, cleanId1, initialAnimal?.id),
    [existingAnimals, cleanId1, campana, initialAnimal]
  );

  // Coincidencia histórica en otras campañas
  const historicalAnimalMatch = useMemo(() => {
    if (duplicateAnimalInCurrentCampaign) return null;
    return findHistoricalAnimalByIdentifier(existingAnimals, campana, cleanId1, initialAnimal?.id);
  }, [existingAnimals, cleanId1, campana, duplicateAnimalInCurrentCampaign, initialAnimal]);

  // Coincidencia en PIGGAN (solo en modo creación y cuando no hay duplicado)
  const pigganMatch = useMemo(() => {
    if (!canUsePigganLookup || duplicateAnimalInCurrentCampaign || pigganRecords.length === 0) {
      return null;
    }
    return findPigganMatchByIdentifiers(pigganRecords, tipo, identificacion1, identificacion2);
  }, [canUsePigganLookup, duplicateAnimalInCurrentCampaign, pigganRecords, tipo, identificacion1, identificacion2]);

  const currentCampaignChipSet = useMemo(() => {
    const set = new Set<string>();
    for (const a of existingAnimals) {
      if (a.esPlazaVacante || a.campana !== campana) continue;
      const chip = normalizeIdentifier(a.identificacion1);
      if (chip) set.add(chip);
    }
    return set;
  }, [existingAnimals, campana]);

  // Coincidencias parciales en la campaña actual (solo misma especie, no bloqueante)
  const currentCampaignPartialMatches = useMemo(() => {
    if (isEditing || duplicateAnimalInCurrentCampaign) {
      return { items: [] as Animal[], totalCount: 0, query: '' };
    }
    return findCurrentCampaignPartialMatches(
      existingAnimals,
      campana,
      tipo,
      identificacion1,
      identificacion2,
      undefined,
      6
    );
  }, [
    isEditing,
    duplicateAnimalInCurrentCampaign,
    existingAnimals,
    campana,
    tipo,
    identificacion1,
    identificacion2,
  ]);

  const pigganPartialSuggestions = useMemo(() => {
    if (
      !canUsePigganLookup ||
      duplicateAnimalInCurrentCampaign ||
      historicalAnimalMatch ||
      pigganMatch ||
      pigganRecords.length === 0
    ) {
      return { items: [] as PigganAnimalRecord[], totalCount: 0, query: '' };
    }
    return findPigganPartialMatches(
      pigganRecords,
      tipo,
      identificacion1,
      identificacion2,
      currentCampaignChipSet,
      6
    );
  }, [
    canUsePigganLookup,
    duplicateAnimalInCurrentCampaign,
    historicalAnimalMatch,
    pigganMatch,
    pigganRecords,
    tipo,
    identificacion1,
    identificacion2,
    currentCampaignChipSet,
  ]);

  const otherCampaignOwners = useMemo(
    () => owners.filter((o) => o.campana && o.campana !== campana),
    [owners, campana]
  );

  const pigganMatchedOwner = useMemo(() => {
    if (!pigganMatch) return null;
    return findMatchingOwnerForPiggan(pigganMatch, campaignOwners);
  }, [pigganMatch, campaignOwners]);

  const pigganHistoricalOwner = useMemo(() => {
    if (!pigganMatch || pigganMatchedOwner) return null;
    return findMatchingOwnerForPiggan(pigganMatch, otherCampaignOwners);
  }, [pigganMatch, pigganMatchedOwner, otherCampaignOwners]);

  const isAnimalFormUnlocked = Boolean(isEditing || (isChipValid && !duplicateAnimalInCurrentCampaign));

  const handleLoadPigganAnimal = (record: PigganAnimalRecord, forceReload = false) => {
    const core = getCorePigganFields(record, tipo);
    if (core.identificacion1 && (forceReload || !identificacion1.trim())) {
      setIdentificacion1(core.identificacion1);
    }
    if (tipo === 'EQUINO') {
      if (core.identificacion2) setIdentificacion2(core.identificacion2);
      if (core.nombreAnimal) setNombreAnimal(core.nombreAnimal);
      if (core.capa) setCapa(core.capa);
    }
    if (core.sexo) setSexo(core.sexo);
    if (core.fechaNacimiento) setFechaNacimiento(core.fechaNacimiento);

    // Respetar el titular si se está ocupando una plaza vacante con propietario asignado
    if (!plazaPrefill?.propietario) {
      const matched = findMatchingOwnerForPiggan(record, campaignOwners);
      if (matched) {
        setPropietario(matched.nombreCompleto);
        lastAutoFilledOwnerRef.current = matched.nombreCompleto;
        if (!rastraPropietario || rastraOwnerMode === 'MISMO') {
          setRastraPropietario(matched.nombreCompleto);
        }
      } else if (forceReload || !propietario || propietario === lastAutoFilledOwnerRef.current) {
        setPropietario('');
        lastAutoFilledOwnerRef.current = '';
      }
    }

    lastAutoFilledPigganIdRef.current = record.id;
  };

  const handleSelectPigganFromPicker = (record: PigganAnimalRecord) => {
    setIsPigganSearchOpen(false);
    const chosenId1 = (record.identificadorPrincipal || '').trim().toUpperCase();
    const histMatch = findHistoricalAnimalByIdentifier(
      existingAnimals,
      campana,
      chosenId1,
      initialAnimal?.id
    );
    if (chosenId1) setIdentificacion1(chosenId1);
    lastAutoFilledPigganIdRef.current = record.id;

    // Prioridad estricta: si ya existe en otra campaña, se cargan los datos de esa campaña
    if (histMatch) {
      handleLoadHistoricalAnimal(histMatch);
      return;
    }

    handleLoadPigganAnimal(record, true);
  };

  const handleOpenQuickOwnerFromPiggan = () => {
    if (!pigganMatch) return;
    setQuickOwnerSeed({
      nombre: pigganMatch.propietarioNombre || '',
      dniCif: pigganMatch.propietarioDniCif || '',
      historicalOwner: pigganHistoricalOwner,
    });
    setIsQuickOwnerOpen(true);
  };

  const handleLoadHistoricalAnimal = (hist: Animal) => {
    if (tipo === 'EQUINO' && hist.nombreAnimal) setNombreAnimal(hist.nombreAnimal);
    if (hist.identificacion2) setIdentificacion2(hist.identificacion2);
    if (hist.sexo) setSexo(hist.sexo);
    if (hist.capa) setCapa(hist.capa);
    if (hist.fechaNacimiento) setFechaNacimiento(hist.fechaNacimiento);
    if (hist.finca) setFinca(hist.finca);

    // Intentar asociar el propietario si está dado de alta en la campaña activa
    if (hist.propietario) {
      const ownerInCamp = campaignOwners.find(
        (o) => o.nombreCompleto.trim().toUpperCase() === hist.propietario.trim().toUpperCase()
      );
      if (ownerInCamp) {
        setPropietario(ownerInCamp.nombreCompleto);
      }
    }

    if (hist.rastra) {
      setHasRastra(true);
      setRastraNombre(hist.rastra.nombre || '');
      setRastraChip(hist.rastra.rastrasChip || '');
      setRastraUeln(hist.rastra.ueln || '');
      setRastraSexo(hist.rastra.sexo || 'H');
      setRastraFN(hist.rastra.fechaNacimiento || '');
      setRastraCapa(hist.rastra.capa || 'TORDO');
      setRastraFechaEntrada(hist.rastra.fechaEntrada || '');
      setRastraFechaSalida(hist.rastra.fechaSalida || '');
      setRastraObservaciones(hist.rastra.observaciones || '');
      if (propietario) {
        setRastraPropietario(propietario);
      }
    }
  };

  // Autocarga de datos del animal histórico al introducir un identificador existente
  useEffect(() => {
    if (!isEditing && isChipValid && !duplicateAnimalInCurrentCampaign && historicalAnimalMatch) {
      if (!nombreAnimal || nombreAnimal === historicalAnimalMatch.nombreAnimal) {
        handleLoadHistoricalAnimal(historicalAnimalMatch);
      }
    }
  }, [historicalAnimalMatch, isChipValid, duplicateAnimalInCurrentCampaign, isEditing]);

  // Autocarga desde PIGGAN solo si NO existe duplicado ni coincidencia histórica en otra campaña
  useEffect(() => {
    if (
      !canUsePigganLookup ||
      duplicateAnimalInCurrentCampaign ||
      historicalAnimalMatch ||
      !pigganMatch
    ) {
      return;
    }
    if (lastAutoFilledPigganIdRef.current === pigganMatch.id) return;
    handleLoadPigganAnimal(pigganMatch, false);
  }, [canUsePigganLookup, duplicateAnimalInCurrentCampaign, historicalAnimalMatch, pigganMatch]);

  if (!isOpen) return null;

  // Plaza input change handler: ensures prefix (HI or HIN) is maintained while allowing manual editing
  const handlePlazaChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value.toUpperCase().replace(/\s+/g, '');
    const isBov = tipo === 'BOVINO' || raw.startsWith('HIN') || raw.startsWith('BV');
    const pref = isBov ? 'HIN' : 'HI';
    if (raw.startsWith('BV')) {
      raw = `HIN${raw.slice(2)}`;
    }
    // Check HIN first since HI is a prefix of HIN
    if (!raw.startsWith('HIN') && !raw.startsWith('HI')) {
      const cleaned = raw.replace(/^(HIN|HI|H|I|N)/, '').replace(/[^0-9A-Z]/g, '');
      raw = `${pref}${cleaned}`;
    } else {
      const currentPref = raw.startsWith('HIN') ? 'HIN' : 'HI';
      const rest = raw.slice(currentPref.length).replace(/[^0-9A-Z]/g, '');
      raw = `${currentPref}${rest}`;
    }
    setPlazaNumero(raw);
  };

  const handlePlazaBlur = () => {
    // Check HIN first, then HI, with fallback for BV
    const match = plazaNumero.trim().toUpperCase().match(/^(HIN|HI|BV)(\d+)$/);
    if (match) {
      let pref = match[1];
      if (pref === 'BV') pref = 'HIN';
      const num = parseInt(match[2], 10);
      if (!isNaN(num)) {
        setPlazaNumero(`${pref}${String(num).padStart(3, '0')}`);
      }
    }
  };

  // Handle owner selection autofill
  const handleSelectOwnerValue = (val: string) => {
    if (!val) return;
    setPropietario(val);
    if (!rastraPropietario || rastraOwnerMode === 'MISMO') {
      setRastraPropietario(val);
    }
    setIsOwnerDropdownOpen(false);
    setTimeout(() => {
      if (tipo === 'EQUINO') {
        nombreAnimalInputRef.current?.focus();
      } else {
        dateInputRef.current?.focus();
      }
    }, 10);
  };

  // Add Document handler (subida directa a Cloudflare R2 vía Presigned URL)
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
      const res = await ApiService.uploadAnimalDocument(
        draftAnimalId,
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
        `El documento "${file.name}" se ha subido a la nube (R2) y adjuntado a la ficha del animal.`,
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

    if (isDocumentFromEntrada(doc)) {
      await dialogService.showWarning(
        'Este documento fue subido desde el módulo de Permisos de Entrada a la Marisma y está vinculado a una solicitud.\n\nPor seguridad, no puede eliminarse desde la ficha del animal. Para eliminarlo, debe retirar el equino o borrar la guía desde dicha solicitud en el módulo de Entradas.',
        'Documento Vinculado a Entradas'
      );
      return;
    }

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
      void apiClient.downloadDocumentSecurely(doc.url, doc.nombre).catch((err) => {
        console.error('[AnimalModal] Error descargando documento:', err);
      });
    } else if (doc.fileData) {
      if (!/^data:(application\/pdf|image\/(png|jpeg|jpg|webp));base64,/i.test(doc.fileData.trim())) {
        return;
      }
      const a = document.createElement('a');
      a.href = doc.fileData.trim();
      a.download = doc.nombre;
      a.rel = 'noopener noreferrer';
      a.click();
    } else {
      // Mock generated blob for existing demo docs
      const blob = new Blob([`Documento oficial de la Marisma de Hinojos: ${doc.nombre}`], {
        type: 'text/plain;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.nombre;
      a.click();
    }
  };

  // Add Annotation handler
  const handleAddAnnotation = () => {
    if (!newNoteText.trim()) return;
    const newNote: Annotation = {
      id: `note-${Date.now()}`,
      fecha: new Date().toLocaleDateString('es-ES'),
      autor: currentUser.nombreCompleto || 'Guarda / Técnico',
      categoria: newNoteCategoria,
      texto: newNoteText.trim(),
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
              texto: editingNoteText.trim(),
            }
          : n
      )
    );
    setEditingNoteId(null);
    setEditingNoteText('');
  };

  // Latest Movement Edit / Delete handlers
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
      if (editMovDraft.tipoMovimiento === 'SALIDA') {
        setEstadoPresencia('FUERA');
      } else {
        setEstadoPresencia('DENTRO');
      }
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
        `El estado de presencia del animal en el censo se revertirá automáticamente al movimiento anterior (o En Marisma si no quedan movimientos previos).`,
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

  const reservePrefix: 'HI' | 'HIN' = tipo === 'BOVINO' ? 'HIN' : 'HI';

  const reservePreviewPlazas = useMemo(() => {
    const safeCount = Math.max(1, Math.min(100, reserveCount || 1));
    const safeStart = Math.max(1, reserveStartNumber || 1);
    const occupiedSet = new Set(
      existingAnimals
        .filter((a) => a.campana === campana && a.plazaNumero)
        .map((a) => a.plazaNumero.trim().toUpperCase())
    );
    const list: Array<{ code: string; conflict: boolean }> = [];
    for (let i = 0; i < safeCount; i++) {
      const code = formatPlazaCode(reservePrefix, safeStart + i, 3);
      list.push({ code, conflict: occupiedSet.has(code) });
    }
    return list;
  }, [existingAnimals, campana, reservePrefix, reserveStartNumber, reserveCount]);

  const handleConfirmReserve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onReservePlazas || isReservingPlazas) return;
    const cleanOwner = reserveOwner.trim().toUpperCase();
    if (!cleanOwner) {
      dialogService.showWarning(
        'Por favor selecciona un propietario oficial del censo para reservar las plazas.',
        'Propietario Obligatorio'
      );
      return;
    }
    const matchedOwner = campaignOwners.find(
      (o) => o.nombreCompleto.trim().toUpperCase() === cleanOwner
    );
    if (!matchedOwner) {
      dialogService.showWarning(
        'Debes seleccionar un propietario dado de alta en la aplicación.',
        'Propietario No Válido'
      );
      return;
    }
    const conflictSlot = reservePreviewPlazas.find((p) => p.conflict);
    if (conflictSlot) {
      dialogService.showWarning(
        `La plaza ${conflictSlot.code} ya existe en la campaña ${campana}. Ajusta el número inicial o utiliza "Reordenar Plazas" para abrir hueco.`,
        'Plaza Existente'
      );
      return;
    }
    try {
      setIsReservingPlazas(true);
      await onReservePlazas({
        campana,
        tipo,
        propietario: matchedOwner.nombreCompleto,
        prefix: reservePrefix,
        startNumber: Math.max(1, reserveStartNumber || 1),
        count: Math.max(1, Math.min(100, reserveCount || 1)),
      });
    } finally {
      setIsReservingPlazas(false);
    }
  };

  // Submit
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const cleanPlaza = plazaNumero.trim().toUpperCase();
    if (!cleanPlaza) {
      dialogService.showWarning(
        `Por favor introduzca el Nº de Plaza (ej. ${tipo === 'BOVINO' ? 'HIN001' : 'HI001'})`,
        'Campo Obligatorio'
      );
      setActiveTab('DATOS');
      return;
    }
    if ((!cleanPlaza.startsWith('HI') && !cleanPlaza.startsWith('HIN') && !cleanPlaza.startsWith('BV')) || cleanPlaza.length < 3) {
      dialogService.showWarning(
        'El campo plaza es obligatorio y debe contener el prefijo de la plaza (ej. HI001 o HIN001).',
        'Formato de Plaza Inválido'
      );
      setActiveTab('DATOS');
      return;
    }

    const isSelfPlaza = Boolean(
      initialAnimal &&
      initialAnimal.plazaNumero.trim().toUpperCase() === cleanPlaza &&
      initialAnimal.campana === campana
    );

    let resolvedReplacePlazaId: string | undefined = replacingPlazaId || undefined;

    const conflictingAnimal = isSelfPlaza
      ? undefined
      : existingAnimals.find(
          (a) =>
            a.campana === campana &&
            a.id !== initialAnimal?.id &&
            a.id !== replacingPlazaId &&
            a.plazaNumero.trim().toUpperCase() === cleanPlaza
        );

    if (conflictingAnimal) {
      const isVacantConflict = Boolean(
        conflictingAnimal.esPlazaVacante || conflictingAnimal.estadoPresencia === 'PLAZA_VACANTE'
      );
      if (isVacantConflict) {
        const confirmedReplace = await dialogService.confirm({
          title: `Ocupar Plaza Vacante ${cleanPlaza}`,
          type: 'warning',
          message:
            `La plaza ${cleanPlaza} figura actualmente como LIBRE en la campaña ${campana} (Titular: ${conflictingAnimal.propietario}).\n\n` +
            `Si guardas este animal aquí, ocupará la plaza ${cleanPlaza} y se retirará el registro vacante anterior para evitar duplicados.\n\n` +
            `¿Deseas ocupar la plaza ${cleanPlaza} con este animal?`,
          confirmText: `Sí, ocupar plaza ${cleanPlaza}`,
          cancelText: 'Cancelar',
        });
        if (!confirmedReplace) {
          setActiveTab('DATOS');
          return;
        }
        resolvedReplacePlazaId = conflictingAnimal.id;
      } else {
        const conflictLabel =
          conflictingAnimal.nombreAnimal || conflictingAnimal.identificacion1 || 'Sin nombre';
        const isTemporal = conflictingAnimal.estadoPresencia === 'FUERA';
        dialogService.showWarning(
          isTemporal
            ? `La plaza "${cleanPlaza}" está reservada temporalmente para "${conflictLabel}" (Titular: ${conflictingAnimal.propietario}). Para sustituirlo sin duplicar la plaza, utiliza el botón "Reocupar Plaza".`
            : `El número de plaza "${cleanPlaza}" ya está ocupado por el animal "${conflictLabel}" (${conflictingAnimal.tipo}) en la campaña ${campana}. La numeración de plaza es única y no puede duplicarse.`,
          isTemporal ? 'Plaza Reservada (Salida Temporal)' : 'Plaza Ocupada'
        );
        setActiveTab('DATOS');
        return;
      }
    }

    const cleanId1 = identificacion1.trim();
    if (!cleanId1) {
      dialogService.showWarning(
        tipo === 'BOVINO'
          ? 'Por favor introduzca el Crotal Oficial (Identificación 1) del vacuno. Es un campo obligatorio para el censo.'
          : 'Por favor introduzca el Microchip (Identificación 1) del equino. Es un campo obligatorio para el censo municipal.',
        'Identificación Obligatoria'
      );
      setActiveTab('DATOS');
      return;
    }

    if (!isEditing && duplicateAnimalInCurrentCampaign) {
      dialogService.showWarning(
        `¡Atención! Ya existe un animal registrado con este identificador en la campaña ${campana} en la Plaza ${duplicateAnimalInCurrentCampaign.plazaNumero} a nombre de "${duplicateAnimalInCurrentCampaign.propietario}". No se permiten duplicados en la misma campaña.`,
        'Identificador Duplicado'
      );
      setActiveTab('DATOS');
      return;
    }

    const normId1 = cleanId1.replace(/\s+/g, '').toUpperCase();
    const normId2 = identificacion2.trim().replace(/\s+/g, '').toUpperCase();
    if (normId1 && normId2 && normId1 === normId2) {
      dialogService.showWarning(
        tipo === 'BOVINO'
          ? 'El Crotal Oficial (Identificación 1) no puede ser igual que el código DIIA (Identificación 2).'
          : 'El Microchip (Identificación 1) no puede ser igual que el UELN / Pasaporte (Identificación 2).',
        'Identificadores Iguales'
      );
      setActiveTab('DATOS');
      return;
    }

    if (!propietario.trim()) {
      dialogService.showWarning('Por favor indique el propietario del animal', 'Propietario Obligatorio');
      setActiveTab('DATOS');
      return;
    }

    let rastraData: Rastra | null = null;
    if (hasRastra) {
      if (!rastraPropietario.trim()) {
        dialogService.showWarning(
          'Debe designar un propietario para la rastra antes de guardar.',
          'Propietario de Rastra Obligatorio'
        );
        setActiveTab('RASTRA');
        return;
      }
      if (!rastraChip.trim()) {
        dialogService.showWarning(
          tipo === 'BOVINO'
            ? 'El Crotal Rastra es obligatorio cuando el animal tiene rastra al pie.'
            : 'El Microchip Rastra es obligatorio cuando el animal tiene rastra al pie.',
          'Identificación de Rastra Obligatoria'
        );
        setActiveTab('RASTRA');
        return;
      }
      const normRastraChip = rastraChip.trim().replace(/\s+/g, '').toUpperCase();
      const normRastraUeln = rastraUeln.trim().replace(/\s+/g, '').toUpperCase();
      if (normRastraChip && normRastraUeln && normRastraChip === normRastraUeln) {
        dialogService.showWarning(
          tipo === 'BOVINO'
            ? 'El Crotal Rastra y el UELN Rastra no pueden ser iguales.'
            : 'El Microchip Rastra y el UELN Rastra no pueden ser iguales.',
          'Identificadores de Rastra Iguales'
        );
        setActiveTab('RASTRA');
        return;
      }
    }
    if (hasRastra && (rastraNombre.trim() || rastraChip.trim() || rastraUeln.trim())) {
      rastraData = {
        id: initialAnimal?.rastra?.id || `rastra-${Date.now()}`,
        propietarioRastra: rastraPropietario.trim() || propietario.trim(),
        rastrasChip: rastraChip.trim(),
        ueln: rastraUeln.trim(),
        nombre: rastraNombre.trim() || 'SIN NOMBRE',
        sexo: rastraSexo,
        fechaNacimiento: rastraFN.trim(),
        capa: rastraCapa.trim(),
        fechaEntrada: rastraFechaEntrada.trim(),
        fechaSalida: rastraFechaSalida.trim(),
        observaciones: rastraObservaciones.trim(),
      };
    }

    const resolvedNombre = tipo === 'BOVINO' ? '' : nombreAnimal.trim().toUpperCase();

    const savedAnimal: Animal = {
      id: initialAnimal?.id || draftAnimalId,
      tipo,
      campana,
      plazaNumero: cleanPlaza,
      propietario: propietario.trim().toUpperCase(),
      finca: finca.trim().toUpperCase() || 'HINOJOS',
      identificacion1: cleanId1,
      identificacion2: identificacion2.trim(),
      nombreAnimal: resolvedNombre,
      sexo,
      fechaNacimiento: fechaNacimiento.trim(),
      capa: capa.trim().toUpperCase() || (tipo === 'BOVINO' ? 'OTRO' : 'TORDO'),
      fechaUltimaRevision: fechaUltimaRevision.trim(),
      estadoPresencia,
      esPlazaVacante: false,
      rastra: rastraData,
      documentos,
      anotaciones,
      saneamiento1: tipo === 'BOVINO' ? saneamiento1 : false,
      saneamiento2: tipo === 'BOVINO' ? saneamiento2 : false,
      creadoEn: initialAnimal?.creadoEn || new Date().toISOString(),
      actualizadoEn: new Date().toISOString(),
    };

    unsavedDocUrlsRef.current.clear();
    onSave(savedAnimal, resolvedReplacePlazaId);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-gray-200 animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Top Bar */}
        <div className="bg-[#0b5333] text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-2xl">{tipo === 'EQUINO' ? '🐎' : '🐂'}</span>
            <div>
              <h2 className="text-lg font-bold">
                {isEditing
                  ? `Editar ${tipo === 'BOVINO' ? 'Bovino' : 'Animal'}: ${tipo === 'BOVINO' ? (initialAnimal.identificacion1 || `Plaza ${initialAnimal.plazaNumero}`) : initialAnimal.nombreAnimal}`
                  : 'Nueva Adjudicación de Plaza'}
              </h2>
              <p className="text-xs text-emerald-200">
                Marisma de Hinojos · Campaña {campana}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation o Selector Alta / Reservar */}
        {!isEditing && !plazaPrefill && onReservePlazas && (
          <div className="bg-emerald-50/70 border-b border-emerald-200 px-5 py-2.5 flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-emerald-900 mr-1">Modo:</span>
            <button
              type="button"
              onClick={() => setCreationMode('ANIMAL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                creationMode === 'ANIMAL'
                  ? 'bg-[#008744] text-white shadow-xs'
                  : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'
              }`}
            >
              Alta de Animal
            </button>
            <button
              type="button"
              onClick={() => setCreationMode('RESERVE')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                creationMode === 'RESERVE'
                  ? 'bg-[#008744] text-white shadow-xs'
                  : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'
              }`}
            >
              Reservar Plazas (Libre)
            </button>
          </div>
        )}

        {creationMode === 'RESERVE' && !isEditing && !plazaPrefill && onReservePlazas ? (
          <form onSubmit={handleConfirmReserve} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 space-y-1">
              <p className="font-bold">Reserva correlativa de huecos sin datos de animal</p>
              <p className="text-amber-900">
                Crea una o varias plazas seguidas con estado <strong>Libre</strong> a nombre de un
                propietario para conservar su numeración correlativa. Más adelante podrás rellenar cada
                una pulsando <strong>Reocupar</strong>.
              </p>
            </div>

            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <label className="block text-xs font-bold text-gray-700">
                Propietario / Ganadero Oficial *
              </label>
              <OwnerSearchSelect
                owners={campaignOwners}
                value={reserveOwner}
                campana={campana}
                isOpen={isReserveOwnerDropdownOpen}
                onOpenChange={setIsReserveOwnerDropdownOpen}
                onSelect={setReserveOwner}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Número de huecos a reservar *
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={reserveCount}
                    onChange={(e) => setReserveCount(Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 1)))}
                    className="w-24 text-sm font-mono font-bold px-3 py-2 border border-gray-300 rounded-lg bg-white text-center"
                    required
                  />
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setReserveCount(preset)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                          reserveCount === preset
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Empezar en el número ({reservePrefix}...) *
                </label>
                <input
                  type="number"
                  min={1}
                  value={reserveStartNumber}
                  onChange={(e) => setReserveStartNumber(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-full text-sm font-mono font-bold px-3 py-2 border border-gray-300 rounded-lg bg-white"
                  required
                />
                <span className="text-[10px] text-gray-500 mt-0.5 block">
                  Sugerido automáticamente tras la última plaza registrada.
                </span>
              </div>
            </div>

            <div className="p-4 bg-white border border-gray-200 rounded-xl space-y-2">
              <div className="text-xs font-bold text-gray-700">
                Vista previa de plazas que quedarán reservadas como &quot;Libre&quot; ({reservePreviewPlazas.length}):
              </div>
              <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto py-1">
                {reservePreviewPlazas.map((slot) => (
                  <span
                    key={slot.code}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-bold border ${
                      slot.conflict
                        ? 'bg-rose-50 text-rose-800 border-rose-300'
                        : 'bg-rose-50/40 text-gray-900 border-rose-200'
                    }`}
                  >
                    <span>{slot.code}</span>
                    <span
                      className={`text-[10px] font-sans px-1.5 py-0.2 rounded-full ${
                        slot.conflict ? 'bg-rose-600 text-white' : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {slot.conflict ? 'Ocupada' : 'Libre'}
                    </span>
                  </span>
                ))}
              </div>
              {reservePreviewPlazas.some((p) => p.conflict) && (
                <p className="text-[11px] font-bold text-rose-700">
                  Hay plazas marcadas como &quot;Ocupada&quot;. Cambia el número inicial o usa &quot;Reordenar Plazas&quot; si necesitas abrir un hueco intermedio.
                </p>
              )}
            </div>

            <div className="pt-4 border-t border-gray-200 flex items-center justify-between">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isReservingPlazas || reservePreviewPlazas.some((p) => p.conflict)}
                className="flex items-center gap-2 px-5 py-2.5 bg-[#008744] hover:bg-[#00743a] disabled:bg-gray-300 disabled:text-gray-500 text-white text-xs sm:text-sm font-bold rounded-lg shadow-sm transition cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>
                  {isReservingPlazas
                    ? 'Reservando...'
                    : `Reservar ${reservePreviewPlazas.length} ${reservePreviewPlazas.length === 1 ? 'Plaza' : 'Plazas'}`}
                </span>
              </button>
            </div>
          </form>
        ) : (
        <>
        {/* Tab Navigation */}
        <div className="flex border-b border-gray-200 bg-gray-50 px-5 pt-2 gap-2 overflow-x-auto text-xs sm:text-sm font-semibold">
          <button
            type="button"
            onClick={() => setActiveTab('DATOS')}
            className={`py-2 px-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'DATOS'
                ? 'border-emerald-700 text-emerald-900 bg-white rounded-t-lg shadow-xs'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <span>📋 Datos del Animal</span>
          </button>

          <button
            type="button"
            disabled={!isAnimalFormUnlocked}
            onClick={() => {
              if (!plazaNumero.trim() || !identificacion1.trim() || !propietario.trim()) {
                dialogService.showWarning(
                  'Debe rellenar primero los campos obligatorios de la madre (Nº Plaza, Microchip/Crotal y Propietario) antes de añadir una rastra.',
                  'Datos de la Madre Incompletos'
                );
                return;
              }
              setActiveTab('RASTRA');
            }}
            className={`py-2 px-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
              !isAnimalFormUnlocked
                ? 'opacity-40 cursor-not-allowed border-transparent text-gray-400'
                : activeTab === 'RASTRA'
                ? 'border-emerald-700 text-emerald-900 bg-white rounded-t-lg shadow-xs'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <Baby className="w-4 h-4 text-amber-600" />
            <span>Rastra (Cría al pie)</span>
            {hasRastra && (
              <span className="w-2 h-2 rounded-full bg-amber-500"></span>
            )}
          </button>

          <button
            type="button"
            disabled={!isAnimalFormUnlocked}
            onClick={() => setActiveTab('DOCUMENTOS')}
            className={`py-2 px-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
              !isAnimalFormUnlocked
                ? 'opacity-40 cursor-not-allowed border-transparent text-gray-400'
                : activeTab === 'DOCUMENTOS'
                ? 'border-emerald-700 text-emerald-900 bg-white rounded-t-lg shadow-xs'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <FileText className="w-4 h-4 text-blue-600" />
            <span>Documentos ({documentos.length})</span>
          </button>

          <button
            type="button"
            disabled={!isAnimalFormUnlocked}
            onClick={() => setActiveTab('ANOTACIONES')}
            className={`py-2 px-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
              !isAnimalFormUnlocked
                ? 'opacity-40 cursor-not-allowed border-transparent text-gray-400'
                : activeTab === 'ANOTACIONES'
                ? 'border-emerald-700 text-emerald-900 bg-white rounded-t-lg shadow-xs'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <MessageSquare className="w-4 h-4 text-emerald-600" />
            <span>Anotaciones ({anotaciones.length})</span>
          </button>

          {isEditing && (
            <button
              type="button"
              disabled={!isAnimalFormUnlocked}
              onClick={() => setActiveTab('MOVIMIENTOS')}
              className={`py-2 px-3 border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                !isAnimalFormUnlocked
                  ? 'opacity-40 cursor-not-allowed border-transparent text-gray-400'
                  : activeTab === 'MOVIMIENTOS'
                  ? 'border-emerald-700 text-emerald-900 bg-white rounded-t-lg shadow-xs'
                  : 'border-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              <History className="w-4 h-4 text-amber-600" />
              <span>Entradas/Salidas ({animalMovements.length})</span>
            </button>
          )}
        </div>

        {/* Modal Form Content */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* TAB 1: DATOS DEL ANIMAL */}
          {activeTab === 'DATOS' && (
            <div className="space-y-4">
              {/* CAMPO 1 OBLIGATORIO: Nº PLAZA + IDENTIFICACIÓN 1 (MICROCHIP / CROTAL) + IDENTIFICACIÓN 2 (UELN / DIIA) */}
              <div className="p-4 bg-slate-50 border-2 border-emerald-500/30 rounded-xl shadow-xs space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="block text-xs font-bold text-gray-800">
                    {tipo === 'BOVINO'
                      ? '1. Identificación Oficial (Plaza, Crotal y DIIA)'
                      : '1. Identificación Oficial (Plaza, Microchip y UELN)'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {canUsePigganLookup && (
                      <button
                        type="button"
                        onClick={() => setIsPigganSearchOpen(true)}
                        disabled={isLoadingPiggan && pigganRecords.length === 0}
                        title={
                          pigganRecords.length > 0
                            ? `Buscar en ${pigganMeta?.archivoNombre || 'documento PIGGAN'}`
                            : 'Abrir buscador de registros PIGGAN'
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-sky-700 hover:bg-sky-800 disabled:bg-sky-300 text-white transition shadow-xs cursor-pointer disabled:cursor-wait"
                      >
                        {isLoadingPiggan ? (
                          <Search className="w-3.5 h-3.5 animate-pulse" />
                        ) : (
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isLoadingPiggan
                            ? 'Cargando PIGGAN...'
                            : pigganRecords.length > 0
                            ? `Buscar en PIGGAN (${pigganRecords.length})`
                            : 'Buscar en PIGGAN'}
                        </span>
                      </button>
                    )}
                    {!isEditing && (
                      <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                        Paso 1: Identificador Obligatorio
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Nº Plaza *
                    </label>
                    {(() => {
                      const clean = plazaNumero.trim().toUpperCase();
                      const isSelfPlaza = Boolean(
                        initialAnimal &&
                        initialAnimal.plazaNumero.trim().toUpperCase() === clean &&
                        initialAnimal.campana === campana
                      );
                      const matchedReplacing = replacingPlazaId
                        ? existingAnimals.find(
                            (a) =>
                              a.id === replacingPlazaId &&
                              a.campana === campana &&
                              a.plazaNumero.trim().toUpperCase() === clean
                          )
                        : undefined;
                      const conflict = isSelfPlaza
                        ? undefined
                        : existingAnimals.find(
                            (a) =>
                              a.campana === campana &&
                              a.id !== initialAnimal?.id &&
                              a.id !== replacingPlazaId &&
                              a.plazaNumero.trim().toUpperCase() === clean
                          );
                      const isVacantConflict = Boolean(
                        conflict && (conflict.esPlazaVacante || conflict.estadoPresencia === 'PLAZA_VACANTE')
                      );
                      const isOccupiedConflict = Boolean(conflict && !isVacantConflict && clean);

                      return (
                        <>
                          <input
                            type="text"
                            disabled={!isAnimalFormUnlocked}
                            value={plazaNumero}
                            onChange={handlePlazaChange}
                            onBlur={handlePlazaBlur}
                            placeholder={tipo === 'BOVINO' ? 'HIN001' : 'HI001'}
                            className={`w-full text-sm px-3.5 py-2.5 border rounded-lg focus:ring-2 font-mono font-bold uppercase transition placeholder:text-gray-400 placeholder:font-normal placeholder:normal-case disabled:bg-gray-100 disabled:text-gray-400 disabled:opacity-60 disabled:cursor-not-allowed ${
                              isOccupiedConflict
                                ? 'border-rose-500 bg-rose-50/50 text-rose-900 focus:ring-rose-500'
                                : isVacantConflict || matchedReplacing
                                ? 'border-amber-500 bg-amber-50/50 text-amber-950 focus:ring-amber-500'
                                : 'border-gray-300 bg-white text-gray-900 focus:ring-emerald-500'
                            }`}
                            required
                          />
                          {isOccupiedConflict && conflict ? (
                            <div className="text-[11px] text-rose-700 font-bold flex flex-col gap-1 mt-1">
                              <span className="flex items-center gap-1">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                {conflict.estadoPresencia === 'FUERA'
                                  ? `Plaza reservada (Fuera Temporal): "${conflict.nombreAnimal || conflict.identificacion1}".`
                                  : `¡Plaza ocupada por "${conflict.nombreAnimal || conflict.identificacion1}"! Debe ser única.`}
                              </span>
                              {conflict.estadoPresencia === 'FUERA' && onReoccupyPlaza && (
                                <button
                                  type="button"
                                  onClick={() => onReoccupyPlaza(conflict)}
                                  className="self-start inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-[10px] font-bold cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Reocupar plaza {clean}</span>
                                </button>
                              )}
                            </div>
                          ) : isVacantConflict && conflict ? (
                            <span className="text-[11px] text-amber-800 font-semibold flex items-start gap-1 mt-1">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                              <span>
                                Plaza libre ({conflict.propietario}). Al guardar ocupará esta plaza sin
                                duplicarla.
                              </span>
                            </span>
                          ) : matchedReplacing ? (
                            <span className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1 mt-1">
                              <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>Reocupando plaza {clean} sin duplicar registros.</span>
                            </span>
                          ) : (
                            <span className="text-[10px] text-gray-500 block mt-0.5">
                              Correlativo automático (editable manualmente).
                            </span>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  <div>
                    <label htmlFor="animal-identificacion1" className="block text-xs font-bold text-gray-700 mb-1">
                      {tipo === 'BOVINO'
                        ? 'Crotal Oficial (Identificación 1) *'
                        : 'Microchip del Animal (Identificación 1) *'}
                    </label>
                    <input
                      ref={identificacion1Ref}
                      id="animal-identificacion1"
                      name="identificacion1"
                      type="text"
                      spellCheck={false}
                      autoComplete="off"
                      value={identificacion1}
                      onChange={(e) => setIdentificacion1(e.target.value.toUpperCase())}
                      placeholder={tipo === 'BOVINO' ? 'EJ. ES011234567890' : 'EJ. 724019010080788'}
                      className={`w-full text-sm px-3.5 py-2.5 border rounded-lg font-mono font-bold tracking-wider uppercase transition-colors placeholder:text-gray-400 placeholder:font-normal placeholder:tracking-normal placeholder:normal-case focus-visible:outline-none focus-visible:ring-2 ${
                        duplicateAnimalInCurrentCampaign
                          ? 'border-rose-500 bg-rose-50 text-rose-900 focus-visible:ring-rose-500'
                          : historicalAnimalMatch
                          ? 'border-emerald-600 bg-emerald-50/50 text-gray-900 focus-visible:ring-emerald-600'
                          : isChipValid
                          ? 'border-emerald-500 bg-white text-gray-900 focus-visible:ring-emerald-500'
                          : 'border-gray-300 bg-white text-gray-900 focus-visible:ring-emerald-500'
                      }`}
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="animal-identificacion2" className="block text-xs font-bold text-gray-700 mb-1">
                      {tipo === 'BOVINO'
                        ? 'Identificación 2 (DIIA / Código)'
                        : 'Identificación 2 (UELN / Pasaporte)'}
                    </label>
                    <input
                      ref={uelnInputRef}
                      id="animal-identificacion2"
                      name="identificacion2"
                      type="text"
                      disabled={!isAnimalFormUnlocked}
                      value={identificacion2}
                      onChange={(e) => setIdentificacion2(e.target.value.toUpperCase())}
                      onKeyDown={(e) => {
                        if (e.key === 'Tab' && !e.shiftKey && isAnimalFormUnlocked) {
                          e.preventDefault();
                          setIsOwnerDropdownOpen(true);
                        }
                      }}
                      placeholder={tipo === 'BOVINO' ? 'EJ. 1234567890' : 'EJ. 724901000121842'}
                      className={`w-full text-sm px-3.5 py-2.5 border rounded-lg font-mono font-semibold uppercase placeholder:normal-case placeholder:text-gray-400 placeholder:font-normal focus-visible:outline-none focus-visible:ring-2 disabled:bg-gray-100 disabled:text-gray-400 disabled:opacity-60 disabled:cursor-not-allowed ${
                        identificacion1.trim() &&
                        identificacion2.trim() &&
                        identificacion1.trim().replace(/\s+/g, '').toUpperCase() ===
                          identificacion2.trim().replace(/\s+/g, '').toUpperCase()
                          ? 'border-rose-500 bg-rose-50 text-rose-900 focus-visible:ring-rose-500'
                          : 'border-gray-300 bg-white text-gray-900 focus-visible:ring-emerald-500'
                      }`}
                    />
                  </div>
                </div>

                {identificacion1.trim() &&
                  identificacion2.trim() &&
                  identificacion1.trim().replace(/\s+/g, '').toUpperCase() ===
                    identificacion2.trim().replace(/\s+/g, '').toUpperCase() && (
                    <div className="text-xs text-rose-800 bg-rose-50 p-3 rounded-lg border border-rose-300 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                      <p className="font-bold">
                        {tipo === 'BOVINO'
                          ? 'El Crotal Oficial (Identificación 1) y el código DIIA (Identificación 2) no pueden ser iguales.'
                          : 'El Microchip (Identificación 1) y el UELN / Pasaporte (Identificación 2) no pueden ser iguales.'}
                      </p>
                    </div>
                  )}

                {/* Feedback según el estado del chip/crotal */}
                {!isChipValid && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 p-2.5 rounded-lg border border-amber-200 flex items-start gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                    <span>
                      Introduzca el {tipo === 'BOVINO' ? 'Crotal Oficial' : 'Microchip'} (mínimo 4 caracteres) para comprobar si existe en otras campañas y activar el resto del formulario.
                    </span>
                  </p>
                )}

                {duplicateAnimalInCurrentCampaign && (
                  <div className="text-xs text-rose-800 bg-rose-50 p-3 rounded-lg border border-rose-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <div className="space-y-0.5">
                      <p className="font-bold">¡Animal ya registrado en la campaña actual ({campana})!</p>
                      <p className="text-[11px] text-rose-700">
                        Pertenece a: <strong>{duplicateAnimalInCurrentCampaign.propietario}</strong> · Plaza: <strong>{duplicateAnimalInCurrentCampaign.plazaNumero}</strong> ({duplicateAnimalInCurrentCampaign.nombreAnimal || 'Sin nombre'}). No se permiten duplicados en la misma campaña.
                      </p>
                    </div>
                  </div>
                )}

                {!duplicateAnimalInCurrentCampaign && historicalAnimalMatch && (
                  <div className="text-xs text-emerald-900 bg-emerald-50/80 p-3 rounded-lg border border-emerald-300 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold flex items-center gap-1.5 text-emerald-900">
                        <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                        ¡Animal encontrado en histórico (Campaña {historicalAnimalMatch.campana})!
                      </span>
                      <button
                        type="button"
                        onClick={() => handleLoadHistoricalAnimal(historicalAnimalMatch)}
                        className="text-[11px] font-bold px-2 py-0.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded transition shadow-xs cursor-pointer"
                      >
                        Recargar Datos
                      </button>
                    </div>
                    <p className="text-[11px] text-emerald-800">
                      Datos recuperados: <strong>{historicalAnimalMatch.tipo === 'BOVINO' ? (historicalAnimalMatch.identificacion1 || `Plaza ${historicalAnimalMatch.plazaNumero}`) : (historicalAnimalMatch.nombreAnimal || 'Sin nombre')}</strong> ({historicalAnimalMatch.sexo === 'H' ? 'Hembra' : 'Macho'}, {historicalAnimalMatch.capa || 'Capa N/D'}). Propietario anterior: <em>{historicalAnimalMatch.propietario}</em>. El formulario ha sido activado para que pueda revisar o modificar los datos.
                    </p>
                    {pigganMatch && (
                      <p className="text-[11px] text-emerald-700/90 italic">
                        También consta en PIGGAN; se han priorizado los datos de la campaña {historicalAnimalMatch.campana}.
                      </p>
                    )}
                  </div>
                )}

                {!duplicateAnimalInCurrentCampaign && !historicalAnimalMatch && pigganMatch && (
                  <div className="text-xs text-sky-950 bg-sky-50/90 p-3 rounded-lg border border-sky-300 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold flex items-center gap-1.5 text-sky-900">
                        <FileSpreadsheet className="w-4 h-4 text-sky-700 shrink-0" />
                        ¡Animal encontrado en PIGGAN{pigganMeta?.fechaDocumento ? ` (${pigganMeta.fechaDocumento})` : ''}!
                      </span>
                      <button
                        type="button"
                        onClick={() => handleLoadPigganAnimal(pigganMatch, true)}
                        className="text-[11px] font-bold px-2.5 py-0.5 bg-sky-700 hover:bg-sky-800 text-white rounded transition shadow-xs cursor-pointer"
                      >
                        Recargar de PIGGAN
                      </button>
                    </div>

                    <p className="text-[11px] text-sky-900">
                      Campos autorrellenados:{' '}
                      <strong>
                        {tipo === 'EQUINO' ? (pigganMatch.nombre || 'Sin nombre') : pigganMatch.identificadorPrincipal}
                      </strong>
                      {` · ${pigganMatch.sexo === 'H' ? 'Hembra' : pigganMatch.sexo === 'M' ? 'Macho' : 'Sexo N/D'}`}
                      {pigganMatch.fechaNacimiento ? ` · FN ${pigganMatch.fechaNacimiento}` : ''}
                      {tipo === 'EQUINO' && pigganMatch.capa ? ` · Capa ${capa || pigganMatch.capa}` : ''}
                      {tipo === 'EQUINO' && pigganMatch.identificadorSecundario ? ` · UELN ${pigganMatch.identificadorSecundario}` : ''}
                      .
                    </p>

                    {plazaPrefill?.propietario &&
                    (!pigganMatchedOwner ||
                      normalizeName(plazaPrefill.propietario) !== normalizeName(pigganMatchedOwner.nombreCompleto)) ? (
                      <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                        Se mantiene el titular de la plaza reservada (<strong>{plazaPrefill.propietario}</strong>). En PIGGAN figura: <strong>{pigganMatch.propietarioNombre || 'Sin nombre'}</strong>
                        {pigganMatch.propietarioDniCif ? ` (${pigganMatch.propietarioDniCif})` : ''}.
                      </div>
                    ) : pigganMatchedOwner ? (
                      <div className="text-[11px] text-emerald-800 flex items-center gap-1.5 font-semibold">
                        <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>
                          Ganadero vinculado en campaña {campana}: <strong>{pigganMatchedOwner.nombreCompleto}</strong>
                        </span>
                      </div>
                    ) : (
                      <div className="text-[11px] text-amber-950 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="font-bold flex items-center gap-1.5 text-amber-900">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>El propietario de PIGGAN no está dado de alta en {campana}</span>
                          </div>
                          <div className="text-amber-900">
                            {pigganMatch.propietarioNombre || 'Sin nombre'}
                            {pigganMatch.propietarioDniCif ? ` · DNI/CIF: ${pigganMatch.propietarioDniCif}` : ''}
                            {pigganHistoricalOwner && (
                              <span className="text-emerald-800 font-semibold">
                                {' '}· Existe en campaña {pigganHistoricalOwner.campana}
                              </span>
                            )}
                          </div>
                        </div>
                        {onQuickCreateOwner && (
                          <button
                            type="button"
                            onClick={handleOpenQuickOwnerFromPiggan}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shadow-xs transition cursor-pointer shrink-0"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>Alta rápida de ganadero</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {!duplicateAnimalInCurrentCampaign &&
                  !historicalAnimalMatch &&
                  !pigganMatch &&
                  pigganPartialSuggestions.items.length > 0 && (
                    <div className="text-xs text-sky-950 bg-sky-50/80 p-3 rounded-lg border border-sky-200 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold flex items-center gap-1.5 text-sky-900">
                          <Search className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                          <span>
                            Posibles coincidencias en PIGGAN ({pigganPartialSuggestions.totalCount})
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsPigganSearchOpen(true)}
                          className="text-[11px] font-bold px-2.5 py-0.5 bg-sky-700 hover:bg-sky-800 text-white rounded transition shadow-xs cursor-pointer"
                        >
                          {pigganPartialSuggestions.totalCount > pigganPartialSuggestions.items.length
                            ? `Ver las ${pigganPartialSuggestions.totalCount} en buscador`
                            : 'Abrir en buscador'}
                        </button>
                      </div>
                      <p className="text-[11px] text-sky-800">
                        Pulsa sobre un registro para cargar sus datos automáticamente:
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {pigganPartialSuggestions.items.map((rec) => {
                          const normRecId = normalizeIdentifier(rec.identificadorPrincipal);
                          const hasHist = Boolean(
                            findHistoricalAnimalByIdentifier(
                              existingAnimals,
                              campana,
                              normRecId,
                              initialAnimal?.id
                            )
                          );
                          return (
                            <button
                              key={rec.id}
                              type="button"
                              onClick={() => handleSelectPigganFromPicker(rec)}
                              className="text-left px-2.5 py-2 rounded-lg bg-white border border-sky-200 hover:border-sky-500 hover:bg-sky-50 transition cursor-pointer flex items-start justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-mono font-bold text-gray-900 text-[11px] truncate">
                                  {rec.identificadorPrincipal || rec.identificadorSecundario || '—'}
                                </div>
                                <div className="text-[10px] text-gray-600 truncate">
                                  {tipo === 'EQUINO' && rec.nombre ? `${rec.nombre} · ` : ''}
                                  {rec.sexo === 'H' ? 'Hembra' : rec.sexo === 'M' ? 'Macho' : 'Sexo N/D'}
                                  {rec.fechaNacimiento ? ` · ${rec.fechaNacimiento}` : ''}
                                </div>
                                <div className="text-[10px] text-gray-500 truncate">
                                  {rec.propietarioNombre || rec.propietarioDniCif || 'Sin titular'}
                                </div>
                              </div>
                              <span
                                className={`shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${
                                  hasHist
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-sky-100 text-sky-800 border-sky-200'
                                }`}
                              >
                                {hasHist ? 'Histórico' : 'Elegir'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {!isEditing &&
                  !duplicateAnimalInCurrentCampaign &&
                  currentCampaignPartialMatches.items.length > 0 && (
                    <div className="text-xs text-amber-950 bg-amber-50/90 p-3 rounded-lg border border-amber-300 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold flex items-center gap-1.5 text-amber-900">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>
                            Posibles coincidencias ya registradas en {campana} (
                            {currentCampaignPartialMatches.totalCount})
                          </span>
                        </span>
                      </div>
                      <p className="text-[11px] text-amber-800">
                        Estas cifras coinciden con animales ya dados de alta en esta campaña. Comprueba que no se trate de un duplicado (puedes continuar si es otro animal):
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {currentCampaignPartialMatches.items.map((ani) => (
                          <div
                            key={ani.id}
                            className="px-2.5 py-2 rounded-lg bg-white border border-amber-200 flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-amber-950 bg-amber-100 px-1.5 py-0.5 rounded text-[10px] shrink-0">
                                  {ani.plazaNumero}
                                </span>
                                <span className="font-mono font-bold text-gray-900 text-[11px] truncate">
                                  {ani.identificacion1 || '—'}
                                </span>
                              </div>
                              {tipo === 'EQUINO' && ani.nombreAnimal && (
                                <div className="text-[10px] font-semibold text-gray-800 truncate mt-0.5">
                                  {ani.nombreAnimal}
                                </div>
                              )}
                              <div className="text-[10px] text-gray-600 truncate mt-0.5">
                                {ani.propietario || 'Sin titular'}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                      {currentCampaignPartialMatches.totalCount >
                        currentCampaignPartialMatches.items.length && (
                        <p className="text-[10px] text-amber-800 font-medium">
                          Mostrando {currentCampaignPartialMatches.items.length} de{' '}
                          {currentCampaignPartialMatches.totalCount} coincidencias. Escribe más dígitos para afinar.
                        </p>
                      )}
                    </div>
                  )}

                {!duplicateAnimalInCurrentCampaign &&
                  !historicalAnimalMatch &&
                  !pigganMatch &&
                  pigganPartialSuggestions.items.length === 0 &&
                  currentCampaignPartialMatches.items.length === 0 &&
                  isChipValid && (
                    <p className="text-[11px] text-emerald-700 flex items-center gap-1.5 font-medium">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      {tipo === 'BOVINO' ? 'Crotal' : 'Microchip'} nuevo sin duplicados · Formulario desbloqueado para nuevo registro.
                    </p>
                  )}
              </div>

              {/* RESTO DE CAMPOS DEL ANIMAL - BLOQUEADOS HASTA QUE SE VALIDE LA IDENTIFICACIÓN 1 */}
              <fieldset
                disabled={!isAnimalFormUnlocked}
                className={`space-y-4 transition-opacity ${
                  !isAnimalFormUnlocked ? 'opacity-40 pointer-events-none select-none' : ''
                }`}
              >
                {/* Propietario row - Buscador integrado de ganaderos dados de alta en la aplicación */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Ganadero / Propietario Oficial (Dado de alta en la aplicación) *
                  </label>
                  <OwnerSearchSelect
                    owners={campaignOwners}
                    value={propietario}
                    campana={campana}
                    disabled={!isAnimalFormUnlocked}
                    isOpen={isOwnerDropdownOpen}
                    onOpenChange={setIsOwnerDropdownOpen}
                    onSelect={handleSelectOwnerValue}
                    onTabOut={(shiftKey) => {
                      if (shiftKey) {
                        uelnInputRef.current?.focus();
                      } else if (tipo === 'EQUINO') {
                        nombreAnimalInputRef.current?.focus();
                      } else {
                        dateInputRef.current?.focus();
                      }
                    }}
                  />
                  <p className="mt-1 text-[11px] text-gray-500">
                    Control de censo: solo se permite escoger ganaderos dados de alta en la aplicación. No se permite entrada manual.
                  </p>
                </div>

                {/* Animal Name, Birth, Coat, Sex */}
                <div className={`grid grid-cols-2 ${tipo === 'BOVINO' ? 'sm:grid-cols-3' : 'sm:grid-cols-4'} gap-3`}>
                  {tipo === 'EQUINO' && (
                    <div className="col-span-2 sm:col-span-1">
                      <label className="block text-xs font-bold text-gray-700 mb-1">
                        Nombre del Animal
                      </label>
                      <input
                        ref={nombreAnimalInputRef}
                        type="text"
                        disabled={!isAnimalFormUnlocked}
                        value={nombreAnimal}
                        onChange={(e) => setNombreAnimal(e.target.value.toUpperCase())}
                        placeholder="EJ. NIEBLA"
                        className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white font-bold text-gray-900 uppercase placeholder:text-gray-400 placeholder:font-normal placeholder:normal-case focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Fecha Nacimiento (FN)
                    </label>
                    <input
                      ref={dateInputRef}
                      type="date"
                      disabled={!isAnimalFormUnlocked}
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
                      Capa / Pelaje
                    </label>
                    <select
                      disabled={!isAnimalFormUnlocked}
                      value={capa}
                      onChange={(e) => setCapa(e.target.value)}
                      className={`w-full text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-emerald-500 cursor-pointer ${
                        !capa ? 'text-gray-400 font-normal' : 'text-gray-900 font-semibold'
                      }`}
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

                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Sexo *
                    </label>
                    <select
                      disabled={!isAnimalFormUnlocked}
                      value={sexo}
                      onChange={(e) => setSexo(e.target.value as 'H' | 'M')}
                      className="w-full text-sm px-3 py-2 border border-gray-300 rounded-lg bg-white font-semibold text-gray-900 focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="H">Hembra (H)</option>
                      <option value="M">Macho (M)</option>
                    </select>
                  </div>
                </div>

                {/* Revision & Marsh presence */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-emerald-50/50 border border-emerald-200 rounded-xl">
                  <div>
                    <label className="block text-xs font-bold text-emerald-950 mb-1">
                      FECHA UL RV (Última Revisión / Entrada)
                    </label>
                    <input
                      type="text"
                      disabled={!isAnimalFormUnlocked}
                      value={fechaUltimaRevision}
                      onChange={(e) => setFechaUltimaRevision(e.target.value.toUpperCase())}
                      placeholder="EJ. 14/05/2026 O ENTRA 26/04/26"
                      className="w-full text-sm px-3 py-2 border border-emerald-300 rounded-lg bg-white text-gray-900 font-medium uppercase placeholder:normal-case placeholder:text-gray-400 placeholder:font-normal focus:ring-2 focus:ring-emerald-500"
                    />
                    <span className="text-[11px] text-gray-500 block mt-1">
                      Última vez revisado por los guardas o anotación como &quot;ENTRA 26/04/26&quot;.
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-emerald-950 mb-1">
                      Estado Actual en la Marisma
                    </label>
                    <select
                      disabled={!isAnimalFormUnlocked}
                      value={estadoPresencia}
                      onChange={(e) => setEstadoPresencia(e.target.value as any)}
                      className="w-full text-sm px-3 py-2 border border-emerald-300 rounded-lg bg-white font-semibold text-gray-900 focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="DENTRO">🟢 Dentro de la Marisma (Presente)</option>
                      <option value="FUERA">⚪ Fuera de la Marisma (En cuadra / trasladado)</option>
                      <option value="PROGRAMADO_ENTRADA">🔵 Entrada Programada</option>
                    </select>
                  </div>
                </div>

                {/* Control de Saneamientos (solo Bovinos) */}
                {tipo === 'BOVINO' && (() => {
                  const sanDates = campaignSaneamientos[campana];
                  const d1 = sanDates?.saneamiento1Fecha || null;
                  const d2 = sanDates?.saneamiento2Fecha || null;
                  const isReadOnlyUser = currentUser.rol !== 'ADMINISTRADOR';
                  const canEdit1 = isAnimalFormUnlocked && !isReadOnlyUser && Boolean(d1 || saneamiento1);
                  const canEdit2 = isAnimalFormUnlocked && !isReadOnlyUser && Boolean(d2 || saneamiento2);
                  return (
                    <div className="p-3.5 bg-teal-50/60 border border-teal-200 rounded-xl space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-teal-950 uppercase tracking-wide flex items-center gap-1.5">
                          <ClipboardCheck className="w-4 h-4 text-teal-700" />
                          <span>Control de Saneamientos · Campaña {campana}</span>
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label
                          className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border transition ${
                            !canEdit1
                              ? 'bg-gray-50 border-gray-200 opacity-75 cursor-not-allowed'
                              : saneamiento1
                              ? 'bg-emerald-50 border-emerald-300 cursor-pointer'
                              : 'bg-white border-teal-200 cursor-pointer hover:bg-teal-50/50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={saneamiento1}
                              disabled={!canEdit1}
                              onChange={(e) => setSaneamiento1(e.target.checked)}
                              className="w-4 h-4 accent-emerald-600 cursor-pointer disabled:cursor-not-allowed"
                            />
                            <div>
                              <div className="text-xs font-bold text-gray-900">1º Saneamiento</div>
                              <div className="text-[11px] font-mono text-gray-500">
                                {d1 ? formatDateDDMMYYYY(d1) : 'Fecha sin definir en campaña'}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              saneamiento1
                                ? 'bg-emerald-100 text-emerald-900'
                                : 'bg-gray-100 text-gray-500'
                            }`}
                          >
                            {saneamiento1 ? 'Pasado' : 'Pendiente'}
                          </span>
                        </label>

                        <label
                          className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border transition ${
                            !canEdit2
                              ? 'bg-gray-50 border-gray-200 opacity-75 cursor-not-allowed'
                              : saneamiento2
                              ? 'bg-emerald-50 border-emerald-300 cursor-pointer'
                              : 'bg-white border-teal-200 cursor-pointer hover:bg-teal-50/50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={saneamiento2}
                              disabled={!canEdit2}
                              onChange={(e) => setSaneamiento2(e.target.checked)}
                              className="w-4 h-4 accent-emerald-600 cursor-pointer disabled:cursor-not-allowed"
                            />
                            <div>
                              <div className="text-xs font-bold text-gray-900">2º Saneamiento</div>
                              <div className="text-[11px] font-mono text-gray-500">
                                {d2 ? formatDateDDMMYYYY(d2) : 'Fecha sin definir en campaña'}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              saneamiento2
                                ? 'bg-emerald-100 text-emerald-900'
                                : 'bg-gray-100 text-gray-500'
                            }`}
                          >
                            {saneamiento2 ? 'Pasado' : 'Pendiente'}
                          </span>
                        </label>
                      </div>
                    </div>
                  );
                })()}
                {isEditing &&
                  initialAnimal &&
                  onReoccupyPlaza &&
                  (estadoPresencia === 'FUERA' || initialAnimal.esPlazaVacante) && (
                    <div className="mt-3 pt-3 border-t border-emerald-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <p className="text-[11px] text-emerald-900">
                        <strong>Plaza {initialAnimal.plazaNumero} pendiente de reocupar:</strong> puedes
                        reingresar este mismo animal o sustituirlo por otro ejemplar.
                      </p>
                      <button
                        type="button"
                        onClick={() => onReoccupyPlaza(initialAnimal)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reocupar Plaza {initialAnimal.plazaNumero}</span>
                      </button>
                    </div>
                  )}
              </fieldset>
            </div>
          )}

          {/* TAB 2: RASTRA (CRÍA AL PIE) */}
          {activeTab === 'RASTRA' && (
            <AnimalRastraTab
              tipo={tipo}
              propietario={propietario}
              hasRastra={hasRastra}
              setHasRastra={setHasRastra}
              rastraOwnerMode={rastraOwnerMode}
              setRastraOwnerMode={setRastraOwnerMode}
              rastraPropietario={rastraPropietario}
              setRastraPropietario={setRastraPropietario}
              setRastraOwnerSearch={setRastraOwnerSearch}
              setShowRastraOwnerPickerModal={setShowRastraOwnerPickerModal}
              rastraExternalOwnerRef={rastraExternalOwnerRef}
              rastraChipRef={rastraChipRef}
              rastraDateInputRef={rastraDateInputRef}
              rastraChip={rastraChip}
              setRastraChip={setRastraChip}
              rastraUeln={rastraUeln}
              setRastraUeln={setRastraUeln}
              rastraNombre={rastraNombre}
              setRastraNombre={setRastraNombre}
              rastraFN={rastraFN}
              setRastraFN={setRastraFN}
              rastraCapa={rastraCapa}
              setRastraCapa={setRastraCapa}
              rastraSexo={rastraSexo}
              setRastraSexo={setRastraSexo}
              rastraFechaEntrada={rastraFechaEntrada}
              setRastraFechaEntrada={setRastraFechaEntrada}
              rastraFechaSalida={rastraFechaSalida}
              setRastraFechaSalida={setRastraFechaSalida}
              rastraObservaciones={rastraObservaciones}
              setRastraObservaciones={setRastraObservaciones}
            />
          )}

          {/* TAB 3: DOCUMENTACIÓN ADJUNTA */}
          {activeTab === 'DOCUMENTOS' && (
            <AnimalDocumentsTab
              documentos={documentos}
              newDocTipo={newDocTipo}
              setNewDocTipo={setNewDocTipo}
              isUploadingDoc={isUploadingDoc}
              uploadError={uploadError}
              onFileUpload={handleFileUpload}
              isDocumentFromEntrada={isDocumentFromEntrada}
              setViewingDoc={setViewingDoc}
              onDownloadDocument={handleDownloadDocument}
              onDeleteDocument={handleDeleteDocument}
              currentUser={currentUser}
              propietario={propietario}
              draftAnimalId={draftAnimalId}
              unsavedDocUrlsRef={unsavedDocUrlsRef}
              onLinkDocumentToOthers={onLinkDocumentToOthers}
            />
          )}

          {/* TAB 4: ANOTACIONES IMPORTANTES / CUADERNO DE CAMPO */}
          {activeTab === 'ANOTACIONES' && (
            <AnimalAnnotationsTab
              anotaciones={anotaciones}
              newNoteCategoria={newNoteCategoria}
              setNewNoteCategoria={setNewNoteCategoria}
              newNoteText={newNoteText}
              setNewNoteText={setNewNoteText}
              onAddAnnotation={handleAddAnnotation}
              editingNoteId={editingNoteId}
              editingNoteText={editingNoteText}
              setEditingNoteText={setEditingNoteText}
              editingNoteCategoria={editingNoteCategoria}
              setEditingNoteCategoria={setEditingNoteCategoria}
              onStartEditAnnotation={handleStartEditAnnotation}
              onSaveEditAnnotation={handleSaveEditAnnotation}
              onCancelEditAnnotation={handleCancelEditAnnotation}
              onDeleteAnnotation={handleDeleteAnnotation}
            />
          )}

          {/* TAB 5: HISTORIAL DE MOVIMIENTOS DEL ANIMAL */}
          {activeTab === 'MOVIMIENTOS' && isEditing && (
            <AnimalMovementsTab
              currentUser={currentUser}
              initialAnimal={initialAnimal}
              animalMovements={animalMovements}
              editingMovementId={editingMovementId}
              editMovDraft={editMovDraft}
              setEditMovDraft={setEditMovDraft}
              isProcessingMovement={isProcessingMovement}
              onRegisterMovement={onRegisterMovement}
              onReoccupyPlaza={onReoccupyPlaza}
              onUpdateMovement={onUpdateMovement}
              onDeleteMovement={onDeleteMovement}
              onStartEditLatestMovement={handleStartEditLatestMovement}
              onCancelEditLatestMovement={handleCancelEditLatestMovement}
              onSaveEditLatestMovement={handleSaveEditLatestMovement}
              onDeleteLatestMovement={handleDeleteLatestMovement}
            />
          )}

          {/* Modal Footer Controls */}
          <div className="pt-4 border-t border-gray-200 flex items-center justify-between">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition"
            >
              Cancelar
            </button>

            <button
              type="submit"
              disabled={!isAnimalFormUnlocked}
              className={`flex items-center gap-2 px-5 py-2.5 text-white text-xs sm:text-sm font-bold rounded-lg shadow-sm transition active:scale-95 ${
                !isAnimalFormUnlocked
                  ? 'bg-gray-300 text-gray-500 cursor-not-allowed opacity-60'
                  : 'bg-[#008744] hover:bg-[#00743a]'
              }`}
            >
              <Save className="w-4 h-4" />
              <span>{isEditing ? 'Guardar Cambios' : 'Registrar Animal'}</span>
            </button>
          </div>
        </form>
        </>
        )}
      </div>

      {/* Visor Oficial de Documentos */}
      <DocumentViewerModal
        isOpen={!!viewingDoc}
        onClose={() => setViewingDoc(null)}
        document={viewingDoc}
      />

      {/* Submodal: Buscador de animales en PIGGAN */}
      {canUsePigganLookup && (
        <PigganSearchModal
          isOpen={isPigganSearchOpen}
          onClose={() => setIsPigganSearchOpen(false)}
          tipo={tipo}
          campana={campana}
          meta={pigganMeta}
          records={pigganRecords}
          isLoading={isLoadingPiggan}
          loadError={pigganLoadError}
          existingAnimals={existingAnimals}
          campaignOwners={campaignOwners}
          allOwners={owners}
          initialSearch={
            identificacion1.trim() || (tipo === 'EQUINO' ? identificacion2.trim() : '')
          }
          onSelectRecord={handleSelectPigganFromPicker}
        />
      )}

      {/* Submodal: Alta rápida de ganadero desde PIGGAN */}
      {onQuickCreateOwner && quickOwnerSeed && (
        <PigganQuickOwnerModal
          isOpen={isQuickOwnerOpen}
          onClose={() => setIsQuickOwnerOpen(false)}
          campana={campana}
          initialNombre={quickOwnerSeed.nombre}
          initialDniCif={quickOwnerSeed.dniCif}
          historicalOwner={quickOwnerSeed.historicalOwner}
          campaignOwners={campaignOwners}
          associations={associations}
          onCreateOwner={onQuickCreateOwner}
          onCreated={(savedOwner) => {
            setPropietario(savedOwner.nombreCompleto);
            lastAutoFilledOwnerRef.current = savedOwner.nombreCompleto;
            if (!rastraPropietario || rastraOwnerMode === 'MISMO') {
              setRastraPropietario(savedOwner.nombreCompleto);
            }
            setIsQuickOwnerOpen(false);
            setQuickOwnerSeed(null);
            dialogService.showSuccess(
              `Ganadero "${savedOwner.nombreCompleto}" dado de alta en la campaña ${campana} y asignado al animal.`,
              'Ganadero Creado'
            );
          }}
        />
      )}

      {/* Submodal: Selector de Ganadero para la Rastra */}
      {showRastraOwnerPickerModal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => setShowRastraOwnerPickerModal(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-lg max-h-[80vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-amber-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5" />
                <h3 className="text-sm sm:text-base font-bold">
                  Elegir Ganadero de la Campaña ({campana})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRastraOwnerPickerModal(false)}
                className="p-1 rounded-lg hover:bg-amber-700 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 border-b border-gray-200 bg-gray-50">
              <input
                type="text"
                autoFocus
                value={rastraOwnerSearch}
                onChange={(e) => setRastraOwnerSearch(e.target.value)}
                placeholder="Buscar por nombre, DNI/CIF o REGA..."
                className="w-full text-sm px-3.5 py-2 border border-gray-300 rounded-lg bg-white text-gray-900 placeholder:text-gray-400 focus:ring-2 focus:ring-amber-500 focus:outline-none"
              />
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
              {campaignOwners
                .filter((o) => {
                  const q = rastraOwnerSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    o.nombreCompleto.toLowerCase().includes(q) ||
                    (o.dniCif || '').toLowerCase().includes(q) ||
                    (o.codigoRega || '').toLowerCase().includes(q)
                  );
                })
                .map((owner) => {
                  const isSelected =
                    rastraPropietario.trim().toUpperCase() === owner.nombreCompleto.trim().toUpperCase();
                  return (
                    <button
                      key={owner.id}
                      type="button"
                      onClick={() => {
                        setRastraPropietario(owner.nombreCompleto);
                        setShowRastraOwnerPickerModal(false);
                      }}
                      className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 hover:bg-amber-50/70 transition cursor-pointer ${
                        isSelected ? 'bg-amber-50' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-gray-900 truncate">
                          {owner.nombreCompleto}
                        </div>
                        <div className="text-xs text-gray-500">
                          DNI/CIF: {owner.dniCif || 'N/D'}
                          {owner.codigoRega ? ` · REGA: ${owner.codigoRega}` : ''}
                        </div>
                      </div>
                      {isSelected && <Check className="w-4 h-4 text-amber-600 shrink-0" />}
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
