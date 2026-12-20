import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { AnimalType, PigganAnimalRecord } from '../types/marisma';
import { ApiService } from '../services/apiService';
import {
  cleanEquinoTextForAi,
  parseBovinoPagesLocally,
  parseEquinoPagesLocally,
  stripBovinoSecondCopy,
  verifyLocalSampleMatchesAi,
} from './pigganLocalParser';
import {
  detectPigganPdfSpecies,
  PigganSpeciesDetectionResult,
} from './pigganDiff';

let workerConfigured = false;
function ensurePdfWorker() {
  if (!workerConfigured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
}

export type PigganExtractionMode = 'HYBRID' | 'LOCAL_ONLY' | 'AI_FULL';

export interface ParsedPage {
  pageNumber: number;
  text: string;
  imageBase64?: string;
}

export interface PdfExtractionProgress {
  phase: 'READING_PDF' | 'VERIFYING_HYBRID' | 'EXTRACTING_AI';
  currentPage: number;
  totalPages: number;
  batchIndex: number;
  totalBatches: number;
  extractedCount: number;
  message: string;
}

export interface ExtractedPdfResult {
  animals: PigganAnimalRecord[];
  totalPages: number;
  batchesUsed: number;
  modeUsed: string;
  fechaDocumento?: string;
  explotacionCodigo?: string;
  advertencias: string[];
}

export interface PigganExtractionCheckpoint {
  especie: AnimalType;
  totalPages: number;
  batches: ParsedPage[][];
  batchResults: Array<{
    animals: PigganAnimalRecord[];
    fechaDocumento?: string;
    explotacionCodigo?: string;
    advertencias: string[];
  } | null>;
  baseRecords?: PigganAnimalRecord[];
  baseMeta?: {
    fechaDocumento?: string;
    explotacionCodigo?: string;
    advertencias: string[];
  };
  modeLabel: string;
}

export class PigganPartialExtractionError extends Error {
  public checkpoint: PigganExtractionCheckpoint;
  public completedBatches: number;
  public totalBatches: number;

  constructor(message: string, checkpoint: PigganExtractionCheckpoint, completedBatches: number) {
    super(message);
    this.name = 'PigganPartialExtractionError';
    this.checkpoint = checkpoint;
    this.completedBatches = completedBatches;
    this.totalBatches = checkpoint.batches.length;
  }
}

/**
 * Reconstruye texto respetando filas (coordenada Y) y columnas (coordenada X)
 * para mantener legible cualquier tabla o ficha oficial de PIGGAN/SIGGAN.
 */
function reconstructPageText(items: any[]): string {
  if (!items || items.length === 0) return '';

  const positioned = items
    .filter((item) => item && typeof item.str === 'string' && item.str.trim() !== '')
    .map((item) => ({
      str: item.str.trim(),
      x: Array.isArray(item.transform) ? Number(item.transform[4]) || 0 : 0,
      y: Array.isArray(item.transform) ? Number(item.transform[5]) || 0 : 0,
    }));

  if (positioned.length === 0) return '';

  positioned.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 3.5) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  const lines: Array<{ y: number; parts: Array<{ x: number; str: string }> }> = [];
  for (const item of positioned) {
    const lastLine = lines[lines.length - 1];
    if (lastLine && Math.abs(lastLine.y - item.y) <= 3.5) {
      lastLine.parts.push({ x: item.x, str: item.str });
    } else {
      lines.push({ y: item.y, parts: [{ x: item.x, str: item.str }] });
    }
  }

  return lines
    .map((line) => {
      line.parts.sort((a, b) => a.x - b.x);
      return line.parts.map((p) => p.str).join(' | ');
    })
    .join('\n');
}

async function renderPageAsJpegBase64(page: any): Promise<string> {
  const viewport = page.getViewport({ scale: 1.35 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  await page.render({ canvasContext: ctx, viewport }).promise;
  const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : '';
}

function buildAiBatchesFromPages(especie: AnimalType, pages: ParsedPage[]): ParsedPage[][] {
  const batches: ParsedPage[][] = [];
  const hasImages = pages.some((p) => Boolean(p.imageBase64));

  if (hasImages) {
    for (const p of pages) {
      batches.push([p]);
    }
    return batches;
  }

  if (especie === 'EQUINO') {
    const MAX_LINES_FIRST_CHUNK = 14;
    const MAX_LINES_PER_SUBCHUNK = 10;

    for (const p of pages) {
      const cleaned = cleanEquinoTextForAi(p.text || '');
      const lines = cleaned.split('\n').filter((l) => l.trim() !== '');
      if (lines.length <= 16) {
        batches.push([{ pageNumber: p.pageNumber, text: cleaned }]);
      } else {
        const headerRef = lines.slice(0, 4).join('\n');
        let cursorIdx = 0;

        const firstEnd = Math.min(MAX_LINES_FIRST_CHUNK, lines.length);
        batches.push([
          {
            pageNumber: p.pageNumber,
            text: lines.slice(0, firstEnd).join('\n'),
          },
        ]);
        cursorIdx = firstEnd;

        while (cursorIdx < lines.length) {
          const nextEnd = Math.min(cursorIdx + MAX_LINES_PER_SUBCHUNK, lines.length);
          batches.push([
            {
              pageNumber: p.pageNumber,
              text: `[COLUMNAS DE REFERENCIA]\n${headerRef}\n[EXTRAER ESTAS FILAS]\n${lines
                .slice(cursorIdx, nextEnd)
                .join('\n')}`,
            },
          ]);
          cursorIdx = nextEnd;
        }
      }
    }
    return batches;
  }

  // BOVINO: limpiar Ejemplar 2 y agrupar 2 páginas por lote para respuestas rápidas y económicas
  const cleanedPages = pages.map((p) => ({
    pageNumber: p.pageNumber,
    text: stripBovinoSecondCopy(p.text || ''),
  }));
  const targetPagesPerBatch = 2;
  for (let i = 0; i < cleanedPages.length; i += targetPagesPerBatch) {
    batches.push(cleanedPages.slice(i, i + targetPagesPerBatch));
  }
  return batches;
}

async function runBatchesWithCheckpoint(params: {
  checkpoint: PigganExtractionCheckpoint;
  onProgress: (progress: PdfExtractionProgress) => void;
  signal?: AbortSignal;
}): Promise<ExtractedPdfResult> {
  const { checkpoint, onProgress, signal } = params;
  const { especie, totalPages, batches, batchResults, baseRecords = [], baseMeta, modeLabel } = checkpoint;
  const totalBatches = batches.length;

  let completedBatches = batchResults.filter(Boolean).length;
  let totalExtracted =
    baseRecords.length +
    batchResults.reduce((acc, r) => acc + (r?.animals?.length || 0), 0);

  onProgress({
    phase: 'EXTRACTING_AI',
    currentPage: 1,
    totalPages,
    batchIndex: completedBatches,
    totalBatches,
    extractedCount: totalExtracted,
    message: `Analizando con IA (${completedBatches} / ${totalBatches} lotes · ${totalExtracted} animales)...`,
  });

  const pendingIndices: number[] = [];
  for (let i = 0; i < totalBatches; i++) {
    if (!batchResults[i]) pendingIndices.push(i);
  }

  const processSingleBatch = async (bIdx: number) => {
    if (signal?.aborted) {
      throw new Error('Proceso cancelado por el usuario.');
    }
    const batchPages = batches[bIdx];
    const maxAttempts = 3;
    let lastError: any = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (signal?.aborted) {
        throw new Error('Proceso cancelado por el usuario.');
      }
      try {
        const res = await ApiService.extractPigganBatch({
          especie,
          pages: batchPages,
          batchIndex: bIdx,
          totalBatches,
        });
        batchResults[bIdx] = res;
        completedBatches++;
        totalExtracted += res.animals.length;

        const lastPageInBatch = batchPages[batchPages.length - 1]?.pageNumber || totalPages;
        onProgress({
          phase: 'EXTRACTING_AI',
          currentPage: lastPageInBatch,
          totalPages,
          batchIndex: completedBatches,
          totalBatches,
          extractedCount: totalExtracted,
          message: `Analizando con IA lote ${completedBatches} de ${totalBatches} (${totalExtracted} animales detectados)...`,
        });
        return;
      } catch (err: any) {
        lastError = err;
        // No reintentar errores de clave inválida o bad request (excepto timeout 504 o rate limit 429)
        const status = err?.status;
        if (status && status >= 400 && status < 500 && status !== 429 && status !== 408) {
          throw err;
        }
        if (attempt < maxAttempts && !signal?.aborted) {
          await new Promise((r) => setTimeout(r, 1500 * attempt));
        }
      }
    }

    throw new PigganPartialExtractionError(
      `Error en el lote ${bIdx + 1}/${totalBatches} (páginas ${batchPages[0].pageNumber}-${batchPages[batchPages.length - 1].pageNumber}): ${lastError?.message || 'Fallo desconocido'}`,
      checkpoint,
      completedBatches
    );
  };

  const hasImages = batches.some((b) => b.some((p) => Boolean(p.imageBase64)));
  const concurrency = hasImages || pendingIndices.length <= 2 ? 1 : 2;
  let cursor = 0;

  const workers = Array.from({ length: concurrency }, async () => {
    while (cursor < pendingIndices.length) {
      if (signal?.aborted) {
        throw new Error('Proceso cancelado por el usuario.');
      }
      const nextBatchIdx = pendingIndices[cursor++];
      await processSingleBatch(nextBatchIdx);
    }
  });

  await Promise.all(workers);

  // Consolidar registros locales (si es híbrido parcial) + lotes de IA
  const allAnimals: PigganAnimalRecord[] = [];
  const allWarnings = new Set<string>(baseMeta?.advertencias || []);
  let fechaDocumento = baseMeta?.fechaDocumento;
  let explotacionCodigo = baseMeta?.explotacionCodigo;

  const seenOnPage = new Set<string>();
  const pushUnique = (a: PigganAnimalRecord) => {
    const idKey = a.identificadorPrincipal || a.identificadorSecundario;
    if (idKey) {
      const pageKey = `${a.paginaPdf}:${idKey}`;
      if (seenOnPage.has(pageKey)) return;
      seenOnPage.add(pageKey);
    }
    allAnimals.push({
      ...a,
      numeroFila: a.numeroFila || allAnimals.length + 1,
    });
  };

  for (const r of baseRecords) {
    pushUnique(r);
  }
  for (const res of batchResults) {
    if (!res) continue;
    if (!fechaDocumento && res.fechaDocumento) fechaDocumento = res.fechaDocumento;
    if (!explotacionCodigo && res.explotacionCodigo) explotacionCodigo = res.explotacionCodigo;
    for (const w of res.advertencias || []) {
      if (w) allWarnings.add(w);
    }
    for (const a of res.animals || []) {
      pushUnique(a);
    }
  }

  allAnimals.sort((a, b) => a.paginaPdf - b.paginaPdf || a.numeroFila - b.numeroFila);

  return {
    animals: allAnimals,
    totalPages,
    batchesUsed: totalBatches + (baseRecords.length > 0 ? 1 : 0),
    modeUsed: modeLabel,
    fechaDocumento,
    explotacionCodigo,
    advertencias: Array.from(allWarnings),
  };
}

export async function resumePigganCheckpoint(params: {
  checkpoint: PigganExtractionCheckpoint;
  onProgress: (progress: PdfExtractionProgress) => void;
  signal?: AbortSignal;
}): Promise<ExtractedPdfResult> {
  return runBatchesWithCheckpoint(params);
}

export async function inspectPigganPdfSpecies(
  file: File,
  maxPagesToInspect = 3
): Promise<PigganSpeciesDetectionResult> {
  ensurePdfWorker();
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages;

  if (totalPages === 0) {
    throw new Error('El archivo PDF no contiene páginas.');
  }

  const pageCount = Math.min(totalPages, maxPagesToInspect);
  const pageTexts: string[] = [];
  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    pageTexts.push(reconstructPageText(textContent.items as any[]));
  }

  return detectPigganPdfSpecies(pageTexts);
}

export async function processPigganPdfWithAi(params: {
  file: File;
  especie: AnimalType;
  mode?: PigganExtractionMode;
  onProgress: (progress: PdfExtractionProgress) => void;
  signal?: AbortSignal;
}): Promise<ExtractedPdfResult> {
  const { file, especie, mode = 'HYBRID', onProgress, signal } = params;
  ensurePdfWorker();

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages;

  if (totalPages === 0) {
    throw new Error('El archivo PDF no contiene páginas.');
  }

  // 1. Leer páginas localmente en el navegador
  const parsedPages: ParsedPage[] = [];
  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    if (signal?.aborted) {
      throw new Error('Proceso cancelado por el usuario.');
    }
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const text = reconstructPageText(textContent.items as any[]);

    let imageBase64: string | undefined;
    if (text.trim().length < 40) {
      imageBase64 = await renderPageAsJpegBase64(page);
    }

    parsedPages.push({ pageNumber: pageNum, text, imageBase64 });

    if (pageNum === 1 || pageNum % 15 === 0 || pageNum === totalPages) {
      onProgress({
        phase: 'READING_PDF',
        currentPage: pageNum,
        totalPages,
        batchIndex: 0,
        totalBatches: 1,
        extractedCount: 0,
        message: `Leyendo PDF localmente (${pageNum} / ${totalPages} páginas)...`,
      });
    }
  }

  // 2. Modo LOCAL_ONLY o HYBRID: intentar extracción estructural local primero
  if (mode === 'LOCAL_ONLY' || mode === 'HYBRID') {
    const localRes =
      especie === 'EQUINO'
        ? parseEquinoPagesLocally(parsedPages)
        : parseBovinoPagesLocally(parsedPages);

    if (mode === 'LOCAL_ONLY') {
      const adv: string[] = [];
      if (localRes.unmatchedPages.length > 0) {
        adv.push(
          `${localRes.unmatchedPages.length} página(s) no coincidieron con el formato estándar (pág. ${localRes.unmatchedPages
            .slice(0, 8)
            .map((p) => p.pageNumber)
            .join(', ')}). Si el PDF cambió de diseño, usa el modo Híbrido o IA Completa.`
        );
      }
      return {
        animals: localRes.records,
        totalPages,
        batchesUsed: 0,
        modeUsed: 'Local directo (0 tokens IA)',
        fechaDocumento: localRes.fechaDocumento,
        explotacionCodigo: localRes.explotacionCodigo,
        advertencias: adv,
      };
    }

    // MODO HÍBRIDO INTELIGENTE:
    // Si la cobertura estructural supera el 85%, hacemos UNA sola mini-llamada IA sobre una muestra pequeña
    // para verificar que el formato/columnas no hayan cambiado.
    if (localRes.records.length > 0 && localRes.coverageRatio >= 0.85 && localRes.sampleBatchPage) {
      onProgress({
        phase: 'VERIFYING_HYBRID',
        currentPage: 1,
        totalPages,
        batchIndex: 0,
        totalBatches: 1,
        extractedCount: localRes.records.length,
        message: `Estructura detectada (${localRes.records.length} registros). Verificando columnas con 1 muestra rápida de IA...`,
      });

      try {
        const sampleCheck = await ApiService.extractPigganBatch({
          especie,
          pages: [localRes.sampleBatchPage],
          batchIndex: 0,
          totalBatches: 1,
        });

        const structureVerified = verifyLocalSampleMatchesAi(
          especie,
          localRes.records,
          sampleCheck.animals
        );

        if (structureVerified) {
          const baseFecha = sampleCheck.fechaDocumento || localRes.fechaDocumento;
          const baseExp = sampleCheck.explotacionCodigo || localRes.explotacionCodigo;

          // Si el 100% de las páginas cuadraron localmente, terminamos al instante con solo 1 llamada IA!
          if (localRes.unmatchedPages.length === 0) {
            return {
              animals: localRes.records,
              totalPages,
              batchesUsed: 1,
              modeUsed: 'Híbrido IA (1 muestra verificada + extracción local)',
              fechaDocumento: baseFecha,
              explotacionCodigo: baseExp,
              advertencias: sampleCheck.advertencias || [],
            };
          }

          // Si quedaron algunas páginas sueltas sin reconocer, mandar SOLO esas páginas a la IA
          const unmatchedBatches = buildAiBatchesFromPages(especie, localRes.unmatchedPages);
          return runBatchesWithCheckpoint({
            checkpoint: {
              especie,
              totalPages,
              batches: unmatchedBatches,
              batchResults: new Array(unmatchedBatches.length).fill(null),
              baseRecords: localRes.records,
              baseMeta: {
                fechaDocumento: baseFecha,
                explotacionCodigo: baseExp,
                advertencias: [
                  `Extracción híbrida: ${localRes.records.length} registros locales verificados + ${localRes.unmatchedPages.length} página(s) procesadas por IA.`,
                ],
              },
              modeLabel: 'Híbrido IA + Respaldo por páginas',
            },
            onProgress,
            signal,
          });
        }

        // Si la muestra IA indica que cambiaron las columnas/formato -> pasar automáticamente a IA Completa
        onProgress({
          phase: 'EXTRACTING_AI',
          currentPage: 1,
          totalPages,
          batchIndex: 0,
          totalBatches: 1,
          extractedCount: 0,
          message: 'Cambio de formato detectado por la IA. Cambiando automáticamente a análisis completo por IA...',
        });
      } catch (sampleErr: any) {
        // Si falló la micro-verificación (p.ej. error de API Key o red), propagar el error claramente
        throw new Error(`No se pudo verificar el formato con tu API de IA: ${sampleErr?.message || 'Error de conexión'}`);
      }
    }
  }

  // 3. MODO IA COMPLETA (o fallback automático cuando el PDF cambia de formato o es escaneado)
  const batches = buildAiBatchesFromPages(especie, parsedPages);
  return runBatchesWithCheckpoint({
    checkpoint: {
      especie,
      totalPages,
      batches,
      batchResults: new Array(batches.length).fill(null),
      modeLabel: `IA Completa (${batches.length} lotes)`,
    },
    onProgress,
    signal,
  });
}
