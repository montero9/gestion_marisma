import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animal,
  AnimalType,
  Association,
  Owner,
  PigganAiConfig,
  PigganAnimalRecord,
  PigganImportMeta,
  Stallion,
} from '../types/marisma';
import { ApiService } from '../services/apiService';
import { dialogService } from '../services/dialogService';
import {
  ExtractedPdfResult,
  PdfExtractionProgress,
  PigganExtractionCheckpoint,
  PigganExtractionMode,
  PigganPartialExtractionError,
  inspectPigganPdfSpecies,
  processPigganPdfWithAi,
  resumePigganCheckpoint,
} from '../utils/pigganPdfExtractor';
import {
  compactPigganDiffForStorage,
  computePigganDiff,
  detectExtractedRecordsSpeciesMismatch,
  PigganSpeciesDetectionResult,
} from '../utils/pigganDiff';
import {
  computePigganComparison,
  computePigganPdfStats,
  downloadPigganExcel,
} from '../utils/pigganComparison';
import { PigganAiConfigPanel } from './PigganAiConfigPanel';
import { PigganStatsPanel } from './PigganStatsPanel';
import { PigganComparisonPanel } from './PigganComparisonPanel';
import { PigganChatModal } from './PigganChatModal';
import { PigganSpeciesWarningModal } from './PigganSpeciesWarningModal';
import { PigganDiffPanel } from './PigganDiffPanel';
import {
  Bot,
  FileUp,
  BarChart2,
  ArrowLeftRight,
  Table2,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Download,
  Search,
  Sparkles,
  FileText,
  XCircle,
  Save,
  RotateCw,
  MessageSquare,
  GitCompare,
  X,
} from 'lucide-react';

export type PigganTopTab = 'EQUINO' | 'BOVINO' | 'CONFIG_IA';
export type PigganSpeciesSubTab = 'ESTADISTICAS_PDF' | 'COMPARATIVA' | 'LISTADO';

interface PigganViewProps {
  animals: Animal[];
  owners: Owner[];
  stallions: Stallion[];
  associations: Association[];
  campaigns: string[];
  activeCampaign: string;
  activeTab?: PigganTopTab;
  onTabChange?: (tab: PigganTopTab) => void;
  activeSubTab?: PigganSpeciesSubTab;
  onSubTabChange?: (sub: PigganSpeciesSubTab) => void;
  onSummaryChange?: (summary: { equinoCount: number; bovinoCount: number; needsAiKey: boolean }) => void;
}

type TopTab = PigganTopTab;
type SpeciesSubTab = PigganSpeciesSubTab;

interface SnapshotBundle {
  meta: PigganImportMeta | null;
  animals: PigganAnimalRecord[];
}

interface PendingPreview {
  especie: AnimalType;
  archivoNombre: string;
  extracted: ExtractedPdfResult;
  provider?: string;
  model?: string;
}

export const PigganView: React.FC<PigganViewProps> = ({
  animals,
  owners,
  stallions,
  associations,
  campaigns,
  activeCampaign,
  activeTab: controlledTopTab,
  onTabChange,
  activeSubTab: controlledSubTab,
  onSubTabChange,
  onSummaryChange,
}) => {
  const [internalTopTab, setInternalTopTab] = useState<TopTab>('EQUINO');
  const topTab = controlledTopTab ?? internalTopTab;
  const setTopTab = (next: TopTab) => {
    setInternalTopTab(next);
    onTabChange?.(next);
  };
  const [internalSubTab, setInternalSubTab] = useState<SpeciesSubTab>('COMPARATIVA');
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = (next: SpeciesSubTab) => {
    setInternalSubTab(next);
    onSubTabChange?.(next);
  };

  const [isLoadingData, setIsLoadingData] = useState(true);
  const [equinoData, setEquinoData] = useState<SnapshotBundle>({ meta: null, animals: [] });
  const [bovinoData, setBovinoData] = useState<SnapshotBundle>({ meta: null, animals: [] });

  const [aiConfig, setAiConfig] = useState<PigganAiConfig | null>(null);
  const [hasAiKey, setHasAiKey] = useState<boolean>(false);

  const [extractionMode, setExtractionMode] = useState<PigganExtractionMode>('HYBRID');
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<PdfExtractionProgress | null>(null);
  const [pendingPreview, setPendingPreview] = useState<PendingPreview | null>(null);
  const [pendingCheckpoint, setPendingCheckpoint] = useState<{
    archivoNombre: string;
    checkpoint: PigganExtractionCheckpoint;
    errorMsg: string;
  } | null>(null);
  const [previewOnlyAlerts, setPreviewOnlyAlerts] = useState(false);
  const [isSavingSnapshot, setIsSavingSnapshot] = useState(false);

  const [listSearch, setListSearch] = useState('');
  const [listOnlyAlerts, setListOnlyAlerts] = useState(false);
  const [listPage, setListPage] = useState(1);
  const [showAllList, setShowAllList] = useState(false);
  const LIST_PAGE_SIZE = 15;

  const [soloDentro, setSoloDentro] = useState<boolean>(false);
  const [incluirSementales, setIncluirSementales] = useState<boolean>(true);
  const [incluirRastras, setIncluirRastras] = useState<boolean>(true);
  const [isChatOpen, setIsChatOpen] = useState<boolean>(false);
  const [isLastDiffOpen, setIsLastDiffOpen] = useState<boolean>(false);
  const [speciesWarning, setSpeciesWarning] = useState<{
    file: File;
    targetSpecies: AnimalType;
    detection: PigganSpeciesDetectionResult;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    loadInitialData();
  }, []);

  useEffect(() => {
    setListSearch('');
    setListPage(1);
  }, [topTab]);

  useEffect(() => {
    setListPage(1);
  }, [listSearch, listOnlyAlerts]);

  useEffect(() => {
    if (!isLoadingData) {
      onSummaryChange?.({
        equinoCount: equinoData.animals.length,
        bovinoCount: bovinoData.animals.length,
        needsAiKey: !hasAiKey && aiConfig?.provider !== 'openai_compatible',
      });
    }
  }, [isLoadingData, equinoData.animals.length, bovinoData.animals.length, hasAiKey, aiConfig?.provider]);

  const loadInitialData = async () => {
    setIsLoadingData(true);
    try {
      const [pigganRes, aiRes] = await Promise.all([
        ApiService.getPigganData(),
        ApiService.getPigganAiConfig(),
      ]);
      setEquinoData(pigganRes.equino || { meta: null, animals: [] });
      setBovinoData(pigganRes.bovino || { meta: null, animals: [] });
      setAiConfig(aiRes);
      setHasAiKey(Boolean(aiRes.hasApiKey));
    } catch (err: any) {
      console.error('Error cargando módulo PIGGAN:', err);
      dialogService.showError(err.message || 'No se pudieron cargar los datos de PIGGAN.');
    } finally {
      setIsLoadingData(false);
    }
  };

  const currentSpecies: AnimalType = topTab === 'BOVINO' ? 'BOVINO' : 'EQUINO';
  const currentSnapshot = currentSpecies === 'EQUINO' ? equinoData : bovinoData;
  const targetCampaign = activeCampaign || campaigns[0] || '2025-2026';

  const lastSavedDiff = currentSnapshot.meta?.resumen?.ultimoCambio || null;
  const lastSavedDiffCount = lastSavedDiff
    ? lastSavedDiff.counts.altas +
      lastSavedDiff.counts.bajas +
      lastSavedDiff.counts.cambiosTitular +
      lastSavedDiff.counts.otrosCambios
    : 0;

  const pendingDiff = useMemo(() => {
    if (!pendingPreview) return null;
    const prevBundle = pendingPreview.especie === 'EQUINO' ? equinoData : bovinoData;
    return computePigganDiff({
      especie: pendingPreview.especie,
      previousAnimals: prevBundle.animals,
      nextAnimals: pendingPreview.extracted.animals,
      archivoAnterior: prevBundle.meta?.archivoNombre,
      fechaDocumentoAnterior: prevBundle.meta?.fechaDocumento,
      archivoNuevo: pendingPreview.archivoNombre,
      fechaDocumentoNuevo: pendingPreview.extracted.fechaDocumento,
    });
  }, [pendingPreview, equinoData, bovinoData]);

  const pendingSpeciesMismatchWarning = useMemo(() => {
    if (!pendingPreview) return null;
    return detectExtractedRecordsSpeciesMismatch(
      pendingPreview.especie,
      pendingPreview.extracted.animals
    );
  }, [pendingPreview]);

  const currentPdfStats = useMemo(
    () =>
      computePigganPdfStats(
        currentSpecies,
        currentSnapshot.animals,
        currentSnapshot.meta?.explotacionCodigo
      ),
    [currentSpecies, currentSnapshot.animals, currentSnapshot.meta?.explotacionCodigo]
  );

  const currentComparison = useMemo(
    () =>
      computePigganComparison({
        especie: currentSpecies,
        pigganAnimals: currentSnapshot.animals,
        appAnimals: animals,
        appOwners: owners,
        appStallions: stallions,
        appAssociations: associations,
        options: {
          campana: targetCampaign,
          soloDentro,
          incluirSementales,
          incluirRastras,
        },
      }),
    [
      currentSpecies,
      currentSnapshot.animals,
      animals,
      owners,
      stallions,
      associations,
      targetCampaign,
      soloDentro,
      incluirSementales,
      incluirRastras,
    ]
  );

  const handleOpenChat = () => {
    if (aiConfig && !hasAiKey && aiConfig.provider !== 'openai_compatible') {
      dialogService
        .confirm({
          title: 'API de IA no configurada',
          message:
            'Para usar el asistente IA sobre el listado de PIGGAN debes configurar tu API Key en Configuración IA. ¿Quieres ir ahora?',
          type: 'warning',
          confirmText: 'Ir a Config IA',
          cancelText: 'Cancelar',
        })
        .then((go) => {
          if (go) setTopTab('CONFIG_IA');
        });
      return;
    }
    setIsChatOpen(true);
  };

  const handleTriggerUpload = () => {
    if (
      extractionMode !== 'LOCAL_ONLY' &&
      aiConfig &&
      !hasAiKey &&
      aiConfig.provider !== 'openai_compatible'
    ) {
      dialogService.confirm({
        title: 'API de IA no configurada',
        message:
          'Para analizar con IA (modo Híbrido o Completo) debes configurar tu API Key, o bien cambiar al modo "Solo Local (0 tokens)". ¿Quieres ir ahora a Configuración IA?',
        type: 'warning',
        confirmText: 'Ir a Config IA',
        cancelText: 'Cancelar',
      }).then((go) => {
        if (go) setTopTab('CONFIG_IA');
      });
      return;
    }
    fileInputRef.current?.click();
  };

  const startPdfExtraction = async (file: File, targetSpecies: AnimalType) => {
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setPendingPreview(null);
    setPendingCheckpoint(null);
    setProgress({
      phase: 'READING_PDF',
      currentPage: 0,
      totalPages: 0,
      batchIndex: 0,
      totalBatches: 1,
      extractedCount: 0,
      message: 'Preparando lectura del PDF...',
    });

    try {
      const extracted = await processPigganPdfWithAi({
        file,
        especie: targetSpecies,
        mode: extractionMode,
        onProgress: setProgress,
        signal: controller.signal,
      });

      if (extracted.animals.length === 0) {
        dialogService.showWarning(
          'No se detectó ningún registro de animal. Revisa que el PDF corresponda a la especie seleccionada o prueba con modo IA Completa.'
        );
        return;
      }

      const mismatchMsg = detectExtractedRecordsSpeciesMismatch(targetSpecies, extracted.animals);
      const advertencias =
        mismatchMsg && !extracted.advertencias.includes(mismatchMsg)
          ? [mismatchMsg, ...extracted.advertencias]
          : extracted.advertencias;

      setPendingPreview({
        especie: targetSpecies,
        archivoNombre: file.name,
        extracted: { ...extracted, advertencias },
        provider: extracted.modeUsed.startsWith('Local') ? 'local' : aiConfig?.provider,
        model: extracted.modeUsed,
      });
      setPreviewOnlyAlerts(false);
    } catch (err: any) {
      if (controller.signal.aborted) {
        dialogService.showInfo('Análisis del PDF cancelado.');
      } else if (err instanceof PigganPartialExtractionError) {
        setPendingCheckpoint({
          archivoNombre: file.name,
          checkpoint: err.checkpoint,
          errorMsg: err.message,
        });
        dialogService.showWarning(
          `${err.message}\n\nSe han conservado ${err.completedBatches} de ${err.totalBatches} lotes ya procesados en memoria para que puedas reanudar sin volver a gastar esos tokens.`
        );
      } else {
        dialogService.showError(err.message || 'Ocurrió un error al procesar el PDF.');
      }
    } finally {
      setIsProcessing(false);
      setProgress(null);
      abortControllerRef.current = null;
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      dialogService.showWarning('Selecciona un archivo PDF válido exportado de PIGGAN.');
      return;
    }

    const targetSpecies = currentSpecies;

    // Verificar localmente (0 tokens) que el PDF corresponda a la especie activa
    try {
      const detection = await inspectPigganPdfSpecies(file);
      if (detection.hasReadableText && detection.detected !== targetSpecies) {
        setSpeciesWarning({ file, targetSpecies, detection });
        return;
      }
    } catch (inspectErr: any) {
      // Si falla la inspección previa, dejar que el flujo principal muestre el error real de lectura
      console.warn('No se pudo inspeccionar la especie previamente:', inspectErr);
    }

    await startPdfExtraction(file, targetSpecies);
  };

  const handleResumeCheckpoint = async () => {
    if (!pendingCheckpoint) return;
    const { archivoNombre, checkpoint } = pendingCheckpoint;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setProgress({
      phase: 'EXTRACTING_AI',
      currentPage: 1,
      totalPages: checkpoint.totalPages,
      batchIndex: checkpoint.batchResults.filter(Boolean).length,
      totalBatches: checkpoint.batches.length,
      extractedCount: 0,
      message: 'Reanudando lotes restantes sin repetir los completados...',
    });

    try {
      const extracted = await resumePigganCheckpoint({
        checkpoint,
        onProgress: setProgress,
        signal: controller.signal,
      });
      setPendingCheckpoint(null);
      setPendingPreview({
        especie: checkpoint.especie,
        archivoNombre,
        extracted,
        provider: aiConfig?.provider,
        model: extracted.modeUsed,
      });
      setPreviewOnlyAlerts(false);
    } catch (err: any) {
      if (controller.signal.aborted) {
        dialogService.showInfo('Reanudación cancelada.');
      } else if (err instanceof PigganPartialExtractionError) {
        setPendingCheckpoint({
          archivoNombre,
          checkpoint: err.checkpoint,
          errorMsg: err.message,
        });
        dialogService.showWarning(err.message);
      } else {
        dialogService.showError(err.message || 'Error al reanudar el análisis.');
      }
    } finally {
      setIsProcessing(false);
      setProgress(null);
      abortControllerRef.current = null;
    }
  };

  const handleCancelExtraction = () => {
    abortControllerRef.current?.abort();
  };

  const handleConfirmSavePreview = async () => {
    if (!pendingPreview) return;
    const { especie, archivoNombre, extracted, provider, model } = pendingPreview;

    setIsSavingSnapshot(true);
    try {
      const prevBundle = especie === 'EQUINO' ? equinoData : bovinoData;
      const diffToPersist = computePigganDiff({
        especie,
        previousAnimals: prevBundle.animals,
        nextAnimals: extracted.animals,
        archivoAnterior: prevBundle.meta?.archivoNombre,
        fechaDocumentoAnterior: prevBundle.meta?.fechaDocumento,
        archivoNuevo: archivoNombre,
        fechaDocumentoNuevo: extracted.fechaDocumento,
      });

      const res = await ApiService.savePigganSnapshot(
        {
          especie,
          archivoNombre,
          fechaImportacion: new Date().toISOString(),
          fechaDocumento: extracted.fechaDocumento,
          explotacionCodigo: extracted.explotacionCodigo,
          totalRegistros: extracted.animals.length,
          totalPaginas: extracted.totalPages,
          proveedorIa: provider,
          modeloIa: model,
          resumen: {
            advertencias: extracted.advertencias,
            paginasProcesadas: extracted.totalPages,
            lotesUsados: extracted.batchesUsed,
            ultimoCambio: compactPigganDiffForStorage(diffToPersist),
          },
        },
        extracted.animals
      );

      if (especie === 'EQUINO') {
        setEquinoData(res.snapshot);
      } else {
        setBovinoData(res.snapshot);
      }

      setPendingPreview(null);
      setSubTab('COMPARATIVA');
      dialogService.showSuccess(
        `Se han guardado ${extracted.animals.length} registros de ${especie} en la base de datos (sustituyendo la carga anterior).`,
        'Datos PIGGAN guardados'
      );
    } catch (err: any) {
      dialogService.showError(err.message || 'Error guardando los datos en base de datos.');
    } finally {
      setIsSavingSnapshot(false);
    }
  };

  const handleClearSpecies = async () => {
    const confirmed = await dialogService.confirm({
      title: `Limpiar datos de ${currentSpecies}`,
      message: `¿Seguro que quieres borrar de la base de datos los ${currentSnapshot.animals.length} registros actuales de ${currentSpecies} en PIGGAN?`,
      type: 'warning',
      isDestructive: true,
      confirmText: 'Sí, borrar datos',
      cancelText: 'Cancelar',
    });
    if (!confirmed) return;

    try {
      await ApiService.clearPigganSnapshot(currentSpecies);
      if (currentSpecies === 'EQUINO') setEquinoData({ meta: null, animals: [] });
      else setBovinoData({ meta: null, animals: [] });
    } catch (err: any) {
      dialogService.showError(err.message || 'No se pudieron borrar los datos.');
    }
  };

  const filteredListRecords = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return currentSnapshot.animals.filter((r) => {
      if (listOnlyAlerts && (!r.alertas || r.alertas.length === 0)) return false;
      if (!q) return true;
      return (
        r.identificadorPrincipal.toLowerCase().includes(q) ||
        r.identificadorSecundario.toLowerCase().includes(q) ||
        r.nombre.toLowerCase().includes(q) ||
        r.propietarioDniCif.toLowerCase().includes(q) ||
        r.propietarioNombre.toLowerCase().includes(q) ||
        (r.morfotipo || '').toLowerCase().includes(q) ||
        (r.capa || '').toLowerCase().includes(q) ||
        (r.estadoActual || '').toLowerCase().includes(q)
      );
    });
  }, [currentSnapshot.animals, listSearch, listOnlyAlerts]);

  const handleExportListCsv = () => {
    if (currentSpecies === 'EQUINO') {
      void downloadPigganExcel(
        `listado_piggan_equino.xlsx`,
        [
          'Fila',
          'Pág',
          'ID Electrónica / Chip',
          'T.S. Equina',
          'Nombre',
          'Morfotipo',
          'Sexo',
          'F. Nacimiento',
          'Capa',
          'Estado',
          'Origen',
          'F. Entrada',
          'Madre',
          'DNI Propietario',
          'Nombre Propietario',
          'Alertas',
        ],
        filteredListRecords.map((r) => [
          r.numeroFila,
          r.paginaPdf,
          r.identificadorPrincipal,
          r.identificadorSecundario,
          r.nombre,
          r.morfotipo,
          r.sexo,
          r.fechaNacimiento,
          r.capa,
          r.estadoActual,
          r.origen,
          r.fechaEntradaExplotacion,
          r.madre,
          r.propietarioDniCif,
          r.propietarioNombre,
          (r.alertas || []).join(' | '),
        ]),
        'Listado Equino'
      );
    } else {
      void downloadPigganExcel(
        `listado_piggan_bovino.xlsx`,
        [
          'Pág',
          'Crotal Oficial',
          'Sexo',
          'F. Nacimiento',
          'Madre',
          'Explotación Nacimiento',
          'F. Incorporación',
          'DNI/CIF Titular',
          'Titular',
          'Lengua Azul',
          'Fecha Vacuna',
          'Baja Animal',
          'F. Expedición DIB',
          'Alertas',
        ],
        filteredListRecords.map((r) => [
          r.paginaPdf,
          r.identificadorPrincipal,
          r.sexo,
          r.fechaNacimiento,
          r.madre,
          r.explotacionNacimiento,
          r.fechaEntradaExplotacion,
          r.propietarioDniCif,
          r.propietarioNombre,
          r.vacunadoLenguaAzul ? 'SI' : 'NO',
          r.fechaVacunacionLenguaAzul,
          r.bajaAnimal,
          r.fechaExpedicionDib,
          (r.alertas || []).join(' | '),
        ]),
        'Listado Bovino'
      );
    }
  };

  const progressPercent = useMemo(() => {
    if (!progress) return 0;
    if (progress.phase === 'READING_PDF') {
      return progress.totalPages > 0
        ? Math.min(20, Math.round((progress.currentPage / progress.totalPages) * 20))
        : 5;
    }
    if (progress.phase === 'VERIFYING_HYBRID') {
      return 55;
    }
    const aiRatio = progress.totalBatches > 0 ? progress.batchIndex / progress.totalBatches : 0;
    return Math.min(100, 20 + Math.round(aiRatio * 80));
  }, [progress]);

  if (isLoadingData) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-10 flex items-center justify-center gap-3 text-gray-600 shadow-sm">
        <Loader2 className="w-6 h-6 animate-spin text-[#008744]" />
        <span className="font-semibold text-sm">Cargando módulo aislado PIGGAN...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Cabecera Principal del Módulo PIGGAN */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 text-[#008744] flex items-center justify-center shrink-0">
              <Bot className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight">
                PIGGAN
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center bg-gray-100 p-1 rounded-xl border border-gray-200 text-xs sm:text-sm font-bold">
              <button
                type="button"
                onClick={() => setTopTab('EQUINO')}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition cursor-pointer ${
                  topTab === 'EQUINO'
                    ? 'bg-[#008744] text-white shadow-sm'
                    : 'text-gray-700 hover:bg-white/70'
                }`}
              >
                <span aria-hidden="true">🐎</span>
                <span>Equino</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                    topTab === 'EQUINO'
                      ? 'bg-white/20 text-white'
                      : 'bg-gray-200 text-gray-700'
                  }`}
                >
                  {equinoData.animals.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTopTab('BOVINO')}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition cursor-pointer ${
                  topTab === 'BOVINO'
                    ? 'bg-[#008744] text-white shadow-sm'
                    : 'text-gray-700 hover:bg-white/70'
                }`}
              >
                <span aria-hidden="true">🐂</span>
                <span>Bovino</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                    topTab === 'BOVINO'
                      ? 'bg-white/20 text-white'
                      : 'bg-gray-200 text-gray-700'
                  }`}
                >
                  {bovinoData.animals.length}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setTopTab('CONFIG_IA')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                topTab === 'CONFIG_IA'
                  ? 'bg-gray-900 text-white shadow-sm'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              <Bot className="w-4 h-4 shrink-0" />
              <span>Configuración IA</span>
              {!hasAiKey && aiConfig?.provider !== 'openai_compatible' && (
                <span
                  className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                  title="Falta configurar API Key"
                />
              )}
            </button>
          </div>
        </div>

        {topTab !== 'CONFIG_IA' && (
          <div className="mt-5 pt-4 border-t border-gray-200 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSubTab('COMPARATIVA')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition cursor-pointer ${
                subTab === 'COMPARATIVA'
                  ? 'bg-[#008744] text-white shadow-sm'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              <ArrowLeftRight className="w-4 h-4 shrink-0" />
              <span>Comparativa con Censo Marisma</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('ESTADISTICAS_PDF')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition cursor-pointer ${
                subTab === 'ESTADISTICAS_PDF'
                  ? 'bg-[#008744] text-white shadow-sm'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              <BarChart2 className="w-4 h-4 shrink-0" />
              <span>Estadísticas del PDF PIGGAN</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('LISTADO')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition cursor-pointer ${
                subTab === 'LISTADO'
                  ? 'bg-[#008744] text-white shadow-sm'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              <Table2 className="w-4 h-4 shrink-0" />
              <span>Listado completo PIGGAN ({currentSnapshot.animals.length})</span>
            </button>
          </div>
        )}
      </div>

      {/* PANEL CONFIGURACIÓN DE IA */}
      {topTab === 'CONFIG_IA' && (
        <PigganAiConfigPanel
          onConfigUpdated={(hasKey, cfg) => {
            setHasAiKey(hasKey);
            setAiConfig(cfg);
          }}
        />
      )}

      {/* PANEL ESPECIE (EQUINO o BOVINO) */}
      {topTab !== 'CONFIG_IA' && (
        <div className="space-y-5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            onChange={handleFileChange}
            className="hidden"
          />

          {/* Barra de estado del último PDF importado + botón de subida */}
          <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#008744] shrink-0" />
                <h3 className="text-sm font-bold text-gray-800 truncate">
                  {currentSnapshot.meta
                    ? currentSnapshot.meta.archivoNombre
                    : `Sin PDF cargado (${currentSpecies === 'EQUINO' ? 'Equino' : 'Bovino'})`}
                </h3>
              </div>
              {currentSnapshot.meta ? (
                <p className="text-xs text-gray-500">
                  {currentSnapshot.animals.length} registros · {currentSnapshot.meta.totalPaginas} págs.
                  {currentSnapshot.meta.fechaDocumento ? ` · Fecha PDF: ${currentSnapshot.meta.fechaDocumento}` : ''}
                  {currentSnapshot.meta.explotacionCodigo ? ` · Explotación: ${currentSnapshot.meta.explotacionCodigo}` : ''}
                </p>
              ) : (
                <p className="text-xs text-gray-500">
                  No hay datos guardados todavía para {currentSpecies}. Sube un PDF de PIGGAN para extraerlo con IA.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
              {!isProcessing && (
                <select
                  value={extractionMode}
                  onChange={(e) => setExtractionMode(e.target.value as PigganExtractionMode)}
                  title="Modo de extracción del PDF"
                  className="h-12 px-3 rounded-lg border border-gray-300 bg-gray-50 text-xs font-bold text-gray-800 focus:ring-2 focus:ring-[#008744] outline-none"
                >
                  <option value="HYBRID">Híbrido IA (Recomendada · ~99% ahorro)</option>
                  <option value="AI_FULL">IA Completa (formato nuevo / escaneado)</option>
                  <option value="LOCAL_ONLY">Solo Local (0 tokens · mismo formato)</option>
                </select>
              )}

              <button
                type="button"
                disabled={isProcessing || isSavingSnapshot}
                onClick={handleTriggerUpload}
                className="h-12 flex items-center gap-2 px-4 rounded-lg bg-[#008744] hover:bg-emerald-700 text-white shadow-sm transition disabled:opacity-50 text-left"
              >
                <FileUp className="w-4 h-4 shrink-0" />
                <span className="flex flex-col leading-tight">
                  <span className="text-xs sm:text-sm font-bold">
                    {currentSnapshot.meta
                      ? `Subir nuevo PDF ${currentSpecies}`
                      : `Subir PDF PIGGAN ${currentSpecies}`}
                  </span>
                  {currentSnapshot.meta && (
                    <span className="text-[10px] font-medium text-emerald-100">
                      Últ. carga: {new Date(currentSnapshot.meta.fechaImportacion).toLocaleString('es-ES')}
                    </span>
                  )}
                </span>
              </button>

              {lastSavedDiff && !isProcessing && (
                <button
                  type="button"
                  onClick={() => setIsLastDiffOpen(true)}
                  className="h-12 flex items-center gap-1.5 px-3.5 rounded-lg border border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100 text-xs font-bold transition cursor-pointer"
                  title="Ver cambios detectados en la última subida de PDF"
                >
                  <GitCompare className="w-4 h-4 text-sky-700 shrink-0" />
                  <span>
                    Últimos cambios
                    {!lastSavedDiff.esPrimeraCarga ? ` (${lastSavedDiffCount})` : ''}
                  </span>
                </button>
              )}

              {currentSnapshot.meta && !isProcessing && (
                <button
                  type="button"
                  onClick={handleClearSpecies}
                  className="h-12 flex items-center gap-1.5 px-3.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-bold transition"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Borrar datos</span>
                </button>
              )}

              {currentSnapshot.animals.length > 0 && !isProcessing && (
                <button
                  type="button"
                  onClick={handleOpenChat}
                  className="h-12 flex items-center gap-1.5 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm transition cursor-pointer"
                  title="Preguntar a la IA sobre el listado y comparativa actual"
                >
                  <MessageSquare className="w-4 h-4 text-emerald-300" />
                  <span>Consultar IA</span>
                </button>
              )}
            </div>
          </div>

          {/* Recuperación de lotes sin desperdiciar tokens si hubo interrupción parcial */}
          {pendingCheckpoint && pendingCheckpoint.checkpoint.especie === currentSpecies && !isProcessing && (
            <div className="bg-red-50 border-2 border-red-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-sm">
              <div className="text-xs text-red-900 space-y-1">
                <p className="font-extrabold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>
                    Extracción pausada en {pendingCheckpoint.archivoNombre} ({pendingCheckpoint.checkpoint.batchResults.filter(Boolean).length} de {pendingCheckpoint.checkpoint.batches.length} lotes ya completados y conservados)
                  </span>
                </p>
                <p className="text-red-700">{pendingCheckpoint.errorMsg}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPendingCheckpoint(null)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-100 text-xs font-bold"
                >
                  Descartar
                </button>
                <button
                  type="button"
                  onClick={handleResumeCheckpoint}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#008744] hover:bg-emerald-700 text-white text-xs font-bold shadow-sm"
                >
                  <RotateCw className="w-4 h-4" />
                  <span>Reanudar lotes pendientes</span>
                </button>
              </div>
            </div>
          )}

          {/* Barra de progreso durante análisis por lotes con IA */}
          {isProcessing && progress && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 space-y-3 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-2.5 text-emerald-900">
                  <Loader2 className="w-5 h-5 animate-spin text-[#008744] shrink-0" />
                  <div>
                    <p className="text-sm font-bold">{progress.message}</p>
                    <p className="text-[11px] text-emerald-700">
                      El archivo se procesa por lotes sin guardar el PDF físico en el servidor. No cierres esta pestaña hasta finalizar.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCancelExtraction}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-red-300 text-red-700 hover:bg-red-50 text-xs font-bold self-start sm:self-center"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Cancelar</span>
                </button>
              </div>
              <div className="w-full h-3 bg-emerald-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#008744] transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <div className="flex justify-between text-[11px] font-semibold text-emerald-800">
                <span>Progreso: {progressPercent}%</span>
                <span>Animales detectados hasta ahora: {progress.extractedCount}</span>
              </div>
            </div>
          )}

          {/* PREVISUALIZACIÓN OBLIGATORIA ANTES DE SUSTITUIR LA BD */}
          {pendingPreview && pendingPreview.especie === currentSpecies && (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-5 space-y-4 shadow-md">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-[#008744] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm sm:text-base font-extrabold text-gray-900">
                      Previsualización lista · {pendingPreview.archivoNombre}
                    </h3>
                    <p className="text-xs text-gray-700 mt-0.5">
                      Extraídos <strong>{pendingPreview.extracted.animals.length}</strong> animales de{' '}
                      <strong>{pendingPreview.extracted.totalPages}</strong> páginas.{' '}
                      Revisa el resumen antes de actualizar el listado PIGGAN (no modifica el censo de la campaña).
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isSavingSnapshot}
                    onClick={() => setPendingPreview(null)}
                    className="px-3.5 py-2 rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-100 text-xs font-bold transition"
                  >
                    Descartar borrador
                  </button>
                  <button
                    type="button"
                    disabled={isSavingSnapshot}
                    onClick={handleConfirmSavePreview}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#008744] hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-sm transition disabled:opacity-50"
                  >
                    {isSavingSnapshot ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    <span>Actualizar listado PIGGAN</span>
                  </button>
                </div>
              </div>

              {pendingSpeciesMismatchWarning && (
                <div className="bg-red-50 border-2 border-red-400 rounded-lg p-3 text-xs text-red-900 flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-extrabold">
                      Advertencia de posible especie equivocada
                    </p>
                    <p>{pendingSpeciesMismatchWarning}</p>
                    <p className="font-semibold text-red-800">
                      Si guardas este documento en {pendingPreview.especie}, podrías crear inconsistencias. Revisa bien antes de confirmar o pulsa &quot;Descartar borrador&quot;.
                    </p>
                  </div>
                </div>
              )}

              {pendingDiff && <PigganDiffPanel diff={pendingDiff} compact />}

              {pendingPreview.extracted.advertencias.length > 0 && (
                <div className="bg-white/90 border border-amber-200 rounded-lg p-3 text-xs text-amber-900">
                  <strong className="flex items-center gap-1.5 mb-1">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    Advertencias globales del documento:
                  </strong>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {pendingPreview.extracted.advertencias.map((adv, idx) => (
                      <li key={idx}>{adv}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-gray-700">
                  Vista previa de registros extraídos ({pendingPreview.extracted.animals.length})
                </span>
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={previewOnlyAlerts}
                    onChange={(e) => setPreviewOnlyAlerts(e.target.checked)}
                    className="rounded text-[#008744]"
                  />
                  <span>
                    Ver solo registros con alertas (
                    {pendingPreview.extracted.animals.filter((a) => a.alertas && a.alertas.length > 0).length})
                  </span>
                </label>
              </div>

              <div className="bg-white rounded-lg border border-amber-200 overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-gray-100 sticky top-0 text-gray-600 uppercase">
                    <tr>
                      <th className="py-1.5 px-2.5">Pág</th>
                      <th className="py-1.5 px-2.5">ID Principal</th>
                      <th className="py-1.5 px-2.5">ID Sec.</th>
                      {pendingPreview.especie === 'EQUINO' && <th className="py-1.5 px-2.5">Nombre</th>}
                      <th className="py-1.5 px-2.5">Sexo</th>
                      <th className="py-1.5 px-2.5">F. Nac.</th>
                      <th className="py-1.5 px-2.5">DNI/CIF</th>
                      <th className="py-1.5 px-2.5">Titular</th>
                      <th className="py-1.5 px-2.5">Alertas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {pendingPreview.extracted.animals
                      .filter((a) => !previewOnlyAlerts || (a.alertas && a.alertas.length > 0))
                      .slice(0, 150)
                      .map((a, idx) => (
                        <tr key={idx} className="hover:bg-gray-50">
                          <td className="py-1.5 px-2.5 text-gray-500">{a.paginaPdf}</td>
                          <td className="py-1.5 px-2.5 font-mono font-semibold text-gray-900">
                            {a.identificadorPrincipal || '—'}
                          </td>
                          <td className="py-1.5 px-2.5 font-mono text-gray-600">
                            {a.identificadorSecundario || '—'}
                          </td>
                          {pendingPreview.especie === 'EQUINO' && (
                            <td className="py-1.5 px-2.5 font-medium">{a.nombre || '—'}</td>
                          )}
                          <td className="py-1.5 px-2.5 font-bold">{a.sexo || '—'}</td>
                          <td className="py-1.5 px-2.5">{a.fechaNacimiento || '—'}</td>
                          <td className="py-1.5 px-2.5 font-mono">{a.propietarioDniCif || '—'}</td>
                          <td className="py-1.5 px-2.5">{a.propietarioNombre || '—'}</td>
                          <td className="py-1.5 px-2.5 text-amber-700">
                            {a.alertas && a.alertas.length > 0 ? a.alertas.join('; ') : 'OK'}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* CONTENIDO DE LA SUB-PESTAÑA ACTIVA */}
          {subTab === 'ESTADISTICAS_PDF' && (
            <PigganStatsPanel
              especie={currentSpecies}
              records={currentSnapshot.animals}
              explotacionCodigo={currentSnapshot.meta?.explotacionCodigo}
            />
          )}

          {subTab === 'COMPARATIVA' && (
            <PigganComparisonPanel
              especie={currentSpecies}
              pigganAnimals={currentSnapshot.animals}
              animals={animals}
              owners={owners}
              stallions={stallions}
              associations={associations}
              campaigns={campaigns}
              activeCampaign={activeCampaign}
              soloDentro={soloDentro}
              onSoloDentroChange={setSoloDentro}
              incluirSementales={incluirSementales}
              onIncluirSementalesChange={setIncluirSementales}
              incluirRastras={incluirRastras}
              onIncluirRastrasChange={setIncluirRastras}
            />
          )}

          {subTab === 'LISTADO' && (
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={listSearch}
                    onChange={(e) => setListSearch(e.target.value)}
                    placeholder="Buscar por ID, nombre, DNI/CIF, propietario, morfotipo, capa..."
                    className="w-full pl-9 pr-3 py-1.5 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-[#008744] outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={listOnlyAlerts}
                      onChange={(e) => setListOnlyAlerts(e.target.checked)}
                      className="rounded text-[#008744]"
                    />
                    <span>Solo con alertas</span>
                  </label>

                  <button
                    type="button"
                    disabled={filteredListRecords.length === 0}
                    onClick={handleExportListCsv}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-xs font-bold transition disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                    <span>Exportar Excel ({filteredListRecords.length})</span>
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-gray-50 sticky top-0 text-gray-600 uppercase text-[11px]">
                      <tr>
                        <th className="py-2.5 px-3 border-b">Pág</th>
                        <th className="py-2.5 px-3 border-b">
                          {currentSpecies === 'EQUINO' ? 'ID Electrónica' : 'Crotal Oficial'}
                        </th>
                        {currentSpecies === 'EQUINO' && (
                          <>
                            <th className="py-2.5 px-3 border-b">T.S. Equina</th>
                            <th className="py-2.5 px-3 border-b">Nombre</th>
                            <th className="py-2.5 px-3 border-b">Morfotipo / Capa</th>
                            <th className="py-2.5 px-3 border-b">Estado</th>
                          </>
                        )}
                        <th className="py-2.5 px-3 border-b">Sexo</th>
                        <th className="py-2.5 px-3 border-b">F. Nacimiento</th>
                        {currentSpecies === 'BOVINO' && (
                          <>
                            <th className="py-2.5 px-3 border-b">F. Incorp.</th>
                            <th className="py-2.5 px-3 border-b">Lengua Azul</th>
                          </>
                        )}
                        <th className="py-2.5 px-3 border-b">DNI / CIF</th>
                        <th className="py-2.5 px-3 border-b">Propietario PDF</th>
                        <th className="py-2.5 px-3 border-b">Alertas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {(showAllList
                        ? filteredListRecords
                        : filteredListRecords.slice(
                            (Math.min(listPage, Math.max(1, Math.ceil(filteredListRecords.length / LIST_PAGE_SIZE))) - 1) * LIST_PAGE_SIZE,
                            Math.min(listPage, Math.max(1, Math.ceil(filteredListRecords.length / LIST_PAGE_SIZE))) * LIST_PAGE_SIZE
                          )
                      ).map((r) => (
                        <tr key={r.id} className="hover:bg-gray-50">
                          <td className="py-2 px-3 text-gray-400">{r.paginaPdf}</td>
                          <td className="py-2 px-3 font-mono font-semibold text-gray-900">
                            {r.identificadorPrincipal || <span className="text-amber-600">—</span>}
                          </td>
                          {currentSpecies === 'EQUINO' && (
                            <>
                              <td className="py-2 px-3 font-mono text-gray-600">
                                {r.identificadorSecundario || '—'}
                              </td>
                              <td className="py-2 px-3 font-medium text-gray-900">{r.nombre || '—'}</td>
                              <td className="py-2 px-3 text-gray-700">
                                <div>{r.morfotipo || '—'}</div>
                                <div className="text-[10px] text-gray-500">{r.capa}</div>
                              </td>
                              <td className="py-2 px-3">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    r.estadoActual === 'LOCALIZADO'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {r.estadoActual || '—'}
                                </span>
                              </td>
                            </>
                          )}
                          <td className="py-2 px-3 font-bold">{r.sexo || '—'}</td>
                          <td className="py-2 px-3">{r.fechaNacimiento || '—'}</td>
                          {currentSpecies === 'BOVINO' && (
                            <>
                              <td className="py-2 px-3">{r.fechaEntradaExplotacion || '—'}</td>
                              <td className="py-2 px-3">
                                {r.vacunadoLenguaAzul ? (
                                  <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                    Sí {r.fechaVacunacionLenguaAzul ? `(${r.fechaVacunacionLenguaAzul})` : ''}
                                  </span>
                                ) : (
                                  <span className="text-gray-400">No consta</span>
                                )}
                              </td>
                            </>
                          )}
                          <td className="py-2 px-3 font-mono font-semibold text-gray-800">
                            {r.propietarioDniCif || '—'}
                          </td>
                          <td className="py-2 px-3 text-gray-800">{r.propietarioNombre || '—'}</td>
                          <td className="py-2 px-3">
                            {r.alertas && r.alertas.length > 0 ? (
                              <span className="text-amber-700 font-semibold">{r.alertas.join('; ')}</span>
                            ) : (
                              <span className="text-emerald-700 font-semibold">OK</span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {filteredListRecords.length === 0 && (
                        <tr>
                          <td colSpan={12} className="py-8 text-center text-gray-400">
                            No hay registros que mostrar.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {filteredListRecords.length > LIST_PAGE_SIZE && (() => {
                  const totalPages = Math.max(1, Math.ceil(filteredListRecords.length / LIST_PAGE_SIZE));
                  const safePage = Math.min(listPage, totalPages);
                  return (
                    <div className="px-4 py-2.5 bg-gray-50 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
                      <span>
                        {showAllList ? (
                          <>
                            Mostrando <strong>todos ({filteredListRecords.length})</strong> registros
                          </>
                        ) : (
                          <>
                            Mostrando{' '}
                            <strong>
                              {(safePage - 1) * LIST_PAGE_SIZE + 1}–
                              {Math.min(safePage * LIST_PAGE_SIZE, filteredListRecords.length)}
                            </strong>{' '}
                            de <strong>{filteredListRecords.length}</strong> registros
                          </>
                        )}
                      </span>
                      <div className="flex items-center gap-2">
                        {!showAllList && (
                          <>
                            <button
                              type="button"
                              disabled={safePage <= 1}
                              onClick={() => setListPage((p) => Math.max(1, p - 1))}
                              className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                            >
                              Anterior
                            </button>
                            <span className="font-bold text-gray-800">
                              Página {safePage} de {totalPages}
                            </span>
                            <button
                              type="button"
                              disabled={safePage >= totalPages}
                              onClick={() => setListPage((p) => Math.min(totalPages, p + 1))}
                              className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed font-semibold cursor-pointer"
                            >
                              Siguiente
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowAllList((prev) => !prev)}
                          className={`px-2.5 py-1 rounded border font-bold transition cursor-pointer ${
                            showAllList
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'
                          }`}
                        >
                          {showAllList ? 'Paginar' : 'Ver todos'}
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
          <PigganChatModal
            isOpen={isChatOpen}
            onClose={() => setIsChatOpen(false)}
            especie={currentSpecies}
            meta={currentSnapshot.meta}
            pigganAnimals={currentSnapshot.animals}
            pdfStats={currentPdfStats}
            comparison={currentComparison}
            campana={targetCampaign}
            soloDentro={soloDentro}
            incluirSementales={incluirSementales}
            incluirRastras={incluirRastras}
          />

          <PigganSpeciesWarningModal
            isOpen={Boolean(speciesWarning)}
            fileName={speciesWarning?.file.name || ''}
            targetSpecies={speciesWarning?.targetSpecies || currentSpecies}
            detection={speciesWarning?.detection || null}
            onCancel={() => setSpeciesWarning(null)}
            onContinueAnyway={() => {
              if (!speciesWarning) return;
              const { file, targetSpecies } = speciesWarning;
              setSpeciesWarning(null);
              void startPdfExtraction(file, targetSpecies);
            }}
            onSwitchSpeciesAndAnalyze={(detectedSpecies) => {
              if (!speciesWarning) return;
              const { file } = speciesWarning;
              setSpeciesWarning(null);
              setTopTab(detectedSpecies);
              void startPdfExtraction(file, detectedSpecies);
            }}
          />

          {isLastDiffOpen && lastSavedDiff && (
            <div
              className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-5 bg-black/55 backdrop-blur-xs"
              onClick={(e) => {
                if (e.target === e.currentTarget) setIsLastDiffOpen(false);
              }}
            >
              <div className="bg-slate-50 rounded-2xl shadow-2xl border border-gray-200 max-w-5xl w-full max-h-[88vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                <div className="bg-[#0b5333] text-white px-5 py-3.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <GitCompare className="w-5 h-5 text-emerald-200" />
                    <div>
                      <h3 className="text-sm sm:text-base font-bold">
                        Últimos cambios registrados ({currentSpecies})
                      </h3>
                      <p className="text-[11px] text-emerald-200">
                        Comparativa guardada el{' '}
                        {new Date(lastSavedDiff.fechaComparacion).toLocaleString('es-ES')}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsLastDiffOpen(false)}
                    className="p-1.5 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800 transition cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="p-4 overflow-y-auto flex-1">
                  <PigganDiffPanel diff={lastSavedDiff} />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
