import http from 'node:http';
import https from 'node:https';
import { dataAdapter } from '../dataAdapter.js';
import { encryptPassword, decryptPassword } from './emailService.js';
import {
  isSafeAiBaseUrl,
  assertSafeAiBaseUrl,
  createPinnedLookup,
  type ResolvedExternalHost,
} from './networkSafety.js';
import {
  AnimalType,
  PigganAiConfig,
  PigganAiProvider,
  PigganAnimalRecord,
} from '../../src/types/marisma.js';

export { isSafeAiBaseUrl, assertSafeAiBaseUrl };

export const PIGGAN_SETTING_KEYS = {
  PROVIDER: 'piggan_ai_provider',
  MODEL: 'piggan_ai_model',
  BASE_URL: 'piggan_ai_base_url',
  API_KEY: 'piggan_ai_api_key',
} as const;

export interface PdfPageInput {
  pageNumber: number;
  text: string;
  imageBase64?: string; // JPEG base64 (sin prefijo data:) como respaldo si la página es escaneada
}

export interface PigganBatchExtractionResult {
  animals: PigganAnimalRecord[];
  fechaDocumento?: string;
  explotacionCodigo?: string;
  advertencias: string[];
}

export interface PigganChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface AiCallOptions {
  jsonMode?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
  history?: PigganChatTurn[];
}

const DEFAULT_MODELS: Record<PigganAiProvider, string> = {
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-sonnet-latest',
  openai_compatible: 'openai/gpt-4o-mini',
};

export async function getPigganAiConfig(): Promise<PigganAiConfig> {
  const rawProvider = ((await dataAdapter.getSetting(PIGGAN_SETTING_KEYS.PROVIDER)) || 'gemini') as PigganAiProvider;
  const provider: PigganAiProvider = ['gemini', 'openai', 'anthropic', 'openai_compatible'].includes(rawProvider)
    ? rawProvider
    : 'gemini';

  const model =
    (await dataAdapter.getSetting(PIGGAN_SETTING_KEYS.MODEL)) || DEFAULT_MODELS[provider];
  const baseUrl = (await dataAdapter.getSetting(PIGGAN_SETTING_KEYS.BASE_URL)) || '';
  const rawKey = (await dataAdapter.getSetting(PIGGAN_SETTING_KEYS.API_KEY)) || '';
  const apiKey = decryptPassword(rawKey);

  return {
    provider,
    model,
    baseUrl,
    apiKey,
    hasApiKey: Boolean(apiKey),
  };
}

export async function savePigganAiConfig(input: Partial<PigganAiConfig>): Promise<void> {
  const stored = await getPigganAiConfig();
  const nextProvider = input.provider !== undefined ? input.provider : stored.provider;
  if (!['gemini', 'openai', 'anthropic', 'openai_compatible'].includes(nextProvider)) {
    throw new Error('Proveedor de IA no válido.');
  }

  const nextBaseUrl =
    input.baseUrl !== undefined ? input.baseUrl.trim() : (stored.baseUrl || '').trim();
  if (nextBaseUrl && !isSafeAiBaseUrl(nextBaseUrl)) {
    throw new Error('La URL base de la API de IA no es válida o no está permitida por seguridad.');
  }

  const hasExplicitNewKey = Boolean(
    input.apiKey &&
    input.apiKey !== '••••••••' &&
    input.apiKey !== '********'
  );
  const destinationChanged =
    nextProvider !== stored.provider || nextBaseUrl !== (stored.baseUrl || '').trim();

  if (destinationChanged && !hasExplicitNewKey && stored.apiKey) {
    const err: any = new Error(
      'Por seguridad, debe introducir nuevamente la API Key al cambiar la URL base o el proveedor de IA.'
    );
    err.statusCode = 400;
    throw err;
  }

  if (input.provider !== undefined) {
    await dataAdapter.setSetting(PIGGAN_SETTING_KEYS.PROVIDER, input.provider);
  }
  if (input.model !== undefined) {
    await dataAdapter.setSetting(PIGGAN_SETTING_KEYS.MODEL, input.model.trim());
  }
  if (input.baseUrl !== undefined) {
    await dataAdapter.setSetting(PIGGAN_SETTING_KEYS.BASE_URL, nextBaseUrl);
  }
  if (hasExplicitNewKey) {
    const encrypted = encryptPassword(input.apiKey!.trim());
    await dataAdapter.setSetting(PIGGAN_SETTING_KEYS.API_KEY, encrypted);
  }
}

/**
 * Ejecuta un POST JSON fijando la IP previamente validada (anti DNS Rebinding)
 * y bloqueando redirecciones 3xx.
 */
async function pinnedPostJson(
  endpointUrl: string,
  headers: Record<string, string>,
  payload: unknown,
  timeoutMs: number,
  pinned: ResolvedExternalHost
): Promise<{ status: number; ok: boolean; bodyText: string }> {
  const parsed = new URL(endpointUrl);
  const isHttps = parsed.protocol === 'https:';
  const bodyBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const transport = isHttps ? https : http;

  return new Promise((resolve, reject) => {
    const req = transport.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'POST',
        headers: {
          ...headers,
          'Content-Length': String(bodyBuf.length),
        },
        lookup: createPinnedLookup(pinned.hostname, pinned.address, pinned.family) as any,
        ...(isHttps ? { servername: parsed.hostname.replace(/^\[|\]$/g, '') } : {}),
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          reject(new Error('Redirección HTTP bloqueada por seguridad en proveedor IA.'));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        const maxResponseBytes = 10 * 1024 * 1024;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxResponseBytes) {
            req.destroy(new Error('La respuesta del proveedor IA excede el tamaño máximo permitido.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          resolve({
            status,
            ok: status >= 200 && status < 300,
            bodyText: Buffer.concat(chunks).toString('utf8'),
          });
        });
        res.on('error', reject);
      }
    );

    req.on('timeout', () => {
      const timeoutErr: any = new Error('Tiempo de espera agotado al contactar el proveedor de IA.');
      timeoutErr.name = 'TimeoutError';
      req.destroy(timeoutErr);
    });
    req.on('error', reject);
    req.write(bodyBuf);
    req.end();
  });
}

/**
 * Extrae el primer JSON válido (objeto o array) de una respuesta de LLM.
 */
function extractJsonFromAiResponse(rawText: string): any {
  const cleaned = (rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    const firstBracket = cleaned.indexOf('[');
    const lastBracket = cleaned.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      return JSON.parse(cleaned.slice(firstBracket, lastBracket + 1));
    }
    throw new Error('La respuesta de la IA no contiene un JSON válido.');
  }
}

async function callGemini(
  config: PigganAiConfig,
  systemPrompt: string,
  userPrompt: string,
  imagesBase64: string[] = [],
  options: AiCallOptions = {}
): Promise<string> {
  const { jsonMode = true, temperature = 0.1, maxOutputTokens, history = [] } = options;
  const model = config.model.trim() || DEFAULT_MODELS.gemini;
  const baseRoot = (config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const endpoint = `${baseRoot}/models/${encodeURIComponent(model)}:generateContent`;

  const contents = history
    .filter((m) => m.content && m.content.trim())
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content.trim() }],
    }));

  const userParts: any[] = [{ text: userPrompt }];
  for (const img of imagesBase64) {
    userParts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: img,
      },
    });
  }
  contents.push({
    role: 'user',
    parts: userParts,
  });

  const generationConfig: Record<string, any> = { temperature };
  if (jsonMode) {
    generationConfig.responseMimeType = 'application/json';
  }
  if (maxOutputTokens) {
    generationConfig.maxOutputTokens = maxOutputTokens;
  }

  const pinned = await assertSafeAiBaseUrl(endpoint);
  if (!pinned) {
    throw new Error('No se pudo validar el destino de Gemini.');
  }

  const response = await pinnedPostJson(
    endpoint,
    {
      'Content-Type': 'application/json',
      'x-goog-api-key': config.apiKey,
    },
    {
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents,
      generationConfig,
    },
    85000,
    pinned
  );

  if (!response.ok) {
    console.error(`[PIGGAN Gemini HTTP ${response.status}]:`, response.bodyText.slice(0, 500));
    throw new Error(`Error comunicando con Gemini (HTTP ${response.status}).`);
  }

  const data: any = JSON.parse(response.bodyText);
  const text = data?.candidates?.[0]?.content?.parts
    ?.map((p: any) => p.text || '')
    .join('\n')
    .trim();

  if (!text) {
    throw new Error('Gemini devolvió una respuesta vacía.');
  }
  return text;
}

async function callOpenAiStyle(
  config: PigganAiConfig,
  systemPrompt: string,
  userPrompt: string,
  imagesBase64: string[] = [],
  options: AiCallOptions = {}
): Promise<string> {
  const { jsonMode = true, temperature = 0.1, maxOutputTokens, history = [] } = options;
  const defaultBase = 'https://api.openai.com/v1';
  const rawBase = (config.baseUrl && config.baseUrl.trim()) || (config.provider === 'openai' ? defaultBase : '');
  if (!rawBase) {
    throw new Error('Debe indicar la URL base para el proveedor compatible con OpenAI.');
  }

  let endpoint = rawBase.replace(/\/+$/, '');
  if (!endpoint.endsWith('/chat/completions')) {
    endpoint = `${endpoint}/chat/completions`;
  }

  const userContent: any =
    imagesBase64.length > 0
      ? [
          { type: 'text', text: userPrompt },
          ...imagesBase64.map((img) => ({
            type: 'image_url',
            image_url: { url: `data:image/jpeg;base64,${img}` },
          })),
        ]
      : userPrompt;

  const model = config.model.trim() || DEFAULT_MODELS[config.provider];
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  const cleanHistory = history
    .filter((m) => m.content && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.trim() }));

  const pinned = await assertSafeAiBaseUrl(endpoint);
  if (!pinned) {
    throw new Error('No se pudo validar el destino OpenAI/Compatible.');
  }

  const doRequest = async (withJsonFormat: boolean) => {
    const bodyPayload: any = {
      model,
      temperature,
      messages: [
        { role: 'system', content: systemPrompt },
        ...cleanHistory,
        { role: 'user', content: userContent },
      ],
    };
    if (maxOutputTokens) {
      bodyPayload.max_tokens = maxOutputTokens;
    }
    if (withJsonFormat) {
      bodyPayload.response_format = { type: 'json_object' };
    }
    return pinnedPostJson(endpoint, headers, bodyPayload, 85000, pinned);
  };

  let response = await doRequest(jsonMode);
  if (jsonMode && response.status === 400) {
    // Algunos endpoints compatibles (ej. Ollama/modelos locales antiguos) no soportan response_format
    response = await doRequest(false);
  }

  if (!response.ok) {
    console.error(`[PIGGAN OpenAI/Compatible HTTP ${response.status}]:`, response.bodyText.slice(0, 500));
    throw new Error(`Error comunicando con API OpenAI/Compatible (HTTP ${response.status}).`);
  }

  const data: any = JSON.parse(response.bodyText);
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('El proveedor OpenAI/Compatible devolvió una respuesta vacía.');
  }
  return String(content).trim();
}

async function callAnthropic(
  config: PigganAiConfig,
  systemPrompt: string,
  userPrompt: string,
  imagesBase64: string[] = [],
  options: AiCallOptions = {}
): Promise<string> {
  const { temperature = 0.1, maxOutputTokens, history = [] } = options;
  const baseRoot = (config.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
  const endpoint = baseRoot.endsWith('/v1/messages') ? baseRoot : `${baseRoot}/v1/messages`;
  const model = config.model.trim() || DEFAULT_MODELS.anthropic;

  const contentBlocks: any[] = [];
  for (const img of imagesBase64) {
    contentBlocks.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: 'image/jpeg',
        data: img,
      },
    });
  }
  contentBlocks.push({ type: 'text', text: userPrompt });

  const cleanMessages: Array<{ role: 'user' | 'assistant'; content: any }> = history
    .filter((m) => m.content && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.trim() }));
  cleanMessages.push({ role: 'user', content: contentBlocks });

  const pinned = await assertSafeAiBaseUrl(endpoint);
  if (!pinned) {
    throw new Error('No se pudo validar el destino de Anthropic.');
  }

  const response = await pinnedPostJson(
    endpoint,
    {
      'Content-Type': 'application/json',
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
    },
    {
      model,
      max_tokens: maxOutputTokens || 8192,
      temperature,
      system: systemPrompt,
      messages: cleanMessages,
    },
    85000,
    pinned
  );

  if (!response.ok) {
    console.error(`[PIGGAN Anthropic HTTP ${response.status}]:`, response.bodyText.slice(0, 500));
    throw new Error(`Error comunicando con Anthropic (HTTP ${response.status}).`);
  }

  const data: any = JSON.parse(response.bodyText);
  const text = (data?.content || [])
    .filter((b: any) => b.type === 'text')
    .map((b: any) => b.text || '')
    .join('\n')
    .trim();

  if (!text) {
    throw new Error('Anthropic devolvió una respuesta vacía.');
  }
  return text;
}

async function callAiProvider(
  config: PigganAiConfig,
  systemPrompt: string,
  userPrompt: string,
  imagesBase64: string[] = [],
  options: AiCallOptions = {}
): Promise<string> {
  if (!config.apiKey && config.provider !== 'openai_compatible') {
    throw new Error('No hay API Key configurada para este proveedor de IA.');
  }
  if (config.baseUrl) {
    await assertSafeAiBaseUrl(config.baseUrl);
  }

  switch (config.provider) {
    case 'gemini':
      return callGemini(config, systemPrompt, userPrompt, imagesBase64, options);
    case 'anthropic':
      return callAnthropic(config, systemPrompt, userPrompt, imagesBase64, options);
    case 'openai':
    case 'openai_compatible':
      return callOpenAiStyle(config, systemPrompt, userPrompt, imagesBase64, options);
    default:
      throw new Error(`Proveedor de IA no soportado: ${config.provider}`);
  }
}

export async function testPigganAiConnection(overrideConfig?: Partial<PigganAiConfig>): Promise<{
  success: boolean;
  message: string;
  latencyMs: number;
  provider: string;
  model: string;
}> {
  const stored = await getPigganAiConfig();
  const storedBase = (stored.baseUrl || '').trim();
  const targetProvider = overrideConfig?.provider || stored.provider;
  const targetBase = (
    overrideConfig?.baseUrl !== undefined ? overrideConfig.baseUrl : stored.baseUrl || ''
  ).trim();
  const hasExplicitNewKey = Boolean(
    overrideConfig?.apiKey &&
    overrideConfig.apiKey !== '••••••••' &&
    overrideConfig.apiKey !== '********'
  );
  const destinationChanged = targetBase !== storedBase || targetProvider !== stored.provider;

  if (destinationChanged && !hasExplicitNewKey && stored.apiKey) {
    throw new Error(
      'Por seguridad, debe introducir explícitamente la API Key al probar una URL base o proveedor distinto al guardado.'
    );
  }

  const merged: PigganAiConfig = {
    provider: targetProvider,
    model: (overrideConfig?.model ?? stored.model) || DEFAULT_MODELS[targetProvider],
    baseUrl: targetBase,
    apiKey: hasExplicitNewKey ? overrideConfig!.apiKey!.trim() : stored.apiKey,
  };

  const startedAt = Date.now();
  const raw = await callAiProvider(
    merged,
    'Eres un asistente de verificación de conectividad. Responde siempre un objeto JSON válido.',
    'Responde únicamente con este JSON exacto: {"ok": true, "status": "connected"}'
  );
  const parsed = extractJsonFromAiResponse(raw);
  const latencyMs = Date.now() - startedAt;

  if (!parsed || (parsed.ok !== true && parsed.status !== 'connected')) {
    return {
      success: true,
      message: `Conexión establecida con ${merged.provider} (${merged.model}) en ${latencyMs} ms.`,
      latencyMs,
      provider: merged.provider,
      model: merged.model,
    };
  }

  return {
    success: true,
    message: `Conexión verificada correctamente con ${merged.provider} · modelo ${merged.model} (${latencyMs} ms).`,
    latencyMs,
    provider: merged.provider,
    model: merged.model,
  };
}

function normalizeSex(raw: any): 'H' | 'M' | '' {
  const val = String(raw || '').trim().toUpperCase();
  if (!val) return '';
  if (val === 'H' || val.startsWith('HEMB') || val === 'F' || val.includes('VACA') || val.includes('YEGUA')) {
    return 'H';
  }
  if (val === 'M' || val.startsWith('MACH') || val.includes('TORO') || val.includes('CABALLO')) {
    return 'M';
  }
  return '';
}

function normalizeIdentifier(raw: any): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

function buildSystemPrompt(especie: AnimalType): string {
  if (especie === 'EQUINO') {
    return `Experto en censo ganadero español PIGGAN/SIGGAN (EQUINO).
Extrae TODOS los equinos del bloque en JSON compacto (usa claves cortas y OMITE claves vacías para responder rápido).

Formato JSON obligatorio:
{
  "fechaDocumento": "string o null",
  "explotacionCodigo": "string o null",
  "advertencias": [],
  "animals": [
    {
      "r": 1,
      "p": 1,
      "id1": "Microchip/ID.Electronica sin espacios (omitir si es '-' o vacío)",
      "id2": "T.S.Equina/UELN sin espacios",
      "nom": "Nombre",
      "esp": "CABALLAR/ASNAL/MULAR",
      "morf": "Morfotipo",
      "sx": "H o M",
      "fnac": "DD/MM/YYYY",
      "capa": "Capa",
      "est": "LOCALIZADO / SUPUESTAMENTE LOCALIZADO",
      "orig": "Origen",
      "expN": "Explotación nacimiento si consta",
      "fEnt": "Fecha entrada expl.",
      "fId": "Fecha identificación",
      "madre": "Código madre (omitir si '-')",
      "dni": "DNI/NIE/CIF propietario sin espacios",
      "prop": "Nombre Propietario tal como figura",
      "al": ["solo si falta ID o dato truncado"]
    }
  ]
}

Reglas:
- Si el texto incluye "[COLUMNAS DE REFERENCIA]", úsalo solo para entender columnas; extrae únicamente los animales bajo "[EXTRAER ESTAS FILAS]".
- No omitas ninguna fila de animal ni inventes letras de nombres truncados.
- Responde EXCLUSIVAMENTE JSON válido sin markdown.`;
  }

  return `Experto en censo ganadero español PIGGAN/SIGGAN (BOVINO / DIB).
Cada página suele ser 1 animal (Ejemplar 1 y Ejemplar 2 repetidos: extrae 1 ÚNICO registro por animal/crotal).
Usa JSON compacto (claves cortas, OMITE claves vacías).

Formato JSON obligatorio:
{
  "fechaDocumento": "string o null",
  "explotacionCodigo": "string o null",
  "advertencias": [],
  "animals": [
    {
      "r": 1,
      "p": 1,
      "id1": "Crotal oficial ES... sin espacios",
      "sx": "H o M",
      "fnac": "DD/MM/YYYY",
      "expN": "Explotación de nacimiento",
      "fEnt": "Fecha incorporación a explotación",
      "madre": "Código madre",
      "dni": "DNI/CIF titular sin espacios",
      "prop": "Nombre titular",
      "vac": true,
      "fVac": "Fecha vacuna lengua azul si consta",
      "baja": "Motivo baja si está marcado",
      "pais": "Países engorde",
      "fExp": "Fecha expedición DIB",
      "al": ["solo si hay dato ilegible"]
    }
  ]
}

Reglas:
- No dupliques un animal por aparecer Ejemplar 1 y Ejemplar 2 en la misma página.
- vac: true solo si aparece "Vacunado de lengua azul"; si no consta, false.
- Responde EXCLUSIVAMENTE JSON válido sin markdown.`;
}

export async function extractPigganBatchWithAi(params: {
  especie: AnimalType;
  pages: PdfPageInput[];
  batchIndex: number;
  totalBatches: number;
}): Promise<PigganBatchExtractionResult> {
  const { especie, pages, batchIndex, totalBatches } = params;
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('El lote de páginas está vacío.');
  }

  const config = await getPigganAiConfig();
  const systemPrompt = buildSystemPrompt(especie);

  const imagesToSend: string[] = [];
  const textBlocks: string[] = [];

  for (const p of pages) {
    const cleanText = (p.text || '').trim();
    textBlocks.push(`=== PÁGINA ${p.pageNumber} ===\n${cleanText || '[Página sin texto seleccionable: ver imagen adjunta]'}`);
    if (p.imageBase64 && !cleanText) {
      imagesToSend.push(p.imageBase64);
    }
  }

  const userPrompt = `Lote ${batchIndex + 1}/${totalBatches}. Especie: ${especie}.\n\n${textBlocks.join('\n\n')}`;

  const rawAiResponse = await callAiProvider(config, systemPrompt, userPrompt, imagesToSend);
  const parsed = extractJsonFromAiResponse(rawAiResponse);

  const rawAnimals = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.animals)
      ? parsed.animals
      : [];

  const normalizedAnimals: PigganAnimalRecord[] = rawAnimals.map((item: any, idx: number) => {
    const pageNum = Number(item?.p ?? item?.paginaPdf) || pages[Math.min(idx, pages.length - 1)]?.pageNumber || 1;
    const rawId1 = item?.id1 ?? item?.identificadorPrincipal ?? item?.crotal ?? item?.microchip;
    const rawId2 = item?.id2 ?? item?.identificadorSecundario ?? item?.tsEquina ?? item?.ueln;
    const ident1 = normalizeIdentifier(rawId1 === '-' ? '' : rawId1);
    const ident2 = normalizeIdentifier(rawId2 === '-' ? '' : rawId2);
    const dni = normalizeIdentifier(item?.dni ?? item?.propietarioDniCif ?? item?.cif);
    const rawAlertas = item?.al ?? item?.alertas;
    const alertas: string[] = Array.isArray(rawAlertas)
      ? rawAlertas.map((x: any) => String(x)).filter(Boolean)
      : [];

    if (!ident1 && !ident2) {
      alertas.push('Sin identificador principal ni secundario legible');
    }
    if (!dni) {
      alertas.push('Sin DNI/CIF de propietario');
    }

    const rawMadre = item?.madre;
    const cleanMadre = normalizeIdentifier(rawMadre === '-' ? '' : rawMadre);

    return {
      id: `pg_${especie.toLowerCase()}_p${pageNum}_b${batchIndex}_i${idx}_${Date.now().toString(36)}`,
      especie,
      numeroFila: Number(item?.r ?? item?.numeroFila) || idx + 1,
      paginaPdf: pageNum,
      identificadorPrincipal: ident1,
      identificadorSecundario: ident2,
      nombre: especie === 'BOVINO' ? '' : String(item?.nom ?? item?.nombre ?? '').trim(),
      especieTexto: String(item?.esp ?? item?.especieTexto ?? (especie === 'BOVINO' ? 'BOVINO' : 'CABALLAR')).trim(),
      morfotipo: String(item?.morf ?? item?.morfotipo ?? '').trim(),
      sexo: normalizeSex(item?.sx ?? item?.sexo),
      fechaNacimiento: String(item?.fnac ?? item?.fechaNacimiento ?? '').trim(),
      capa: String(item?.capa ?? '').trim(),
      estadoActual: String(item?.est ?? item?.estadoActual ?? '').trim().toUpperCase(),
      origen: String(item?.orig ?? item?.origen ?? '').trim(),
      explotacionNacimiento: normalizeIdentifier(item?.expN ?? item?.explotacionNacimiento),
      fechaEntradaExplotacion: String(item?.fEnt ?? item?.fechaEntradaExplotacion ?? '').trim(),
      fechaIdentificacion: String(item?.fId ?? item?.fechaIdentificacion ?? '').trim(),
      madre: cleanMadre,
      propietarioDniCif: dni,
      propietarioNombre: String(item?.prop ?? item?.propietarioNombre ?? '').trim(),
      vacunadoLenguaAzul: Boolean(item?.vac ?? item?.vacunadoLenguaAzul),
      fechaVacunacionLenguaAzul: String(item?.fVac ?? item?.fechaVacunacionLenguaAzul ?? '').trim(),
      bajaAnimal: String(item?.baja ?? item?.bajaAnimal ?? '').trim(),
      paisesEngorde: String(item?.pais ?? item?.paisesEngorde ?? '').trim(),
      fechaExpedicionDib: String(item?.fExp ?? item?.fechaExpedicionDib ?? '').trim(),
      alertas,
    };
  });

  return {
    animals: normalizedAnimals,
    fechaDocumento: parsed?.fechaDocumento ? String(parsed.fechaDocumento).trim() : undefined,
    explotacionCodigo: parsed?.explotacionCodigo ? String(parsed.explotacionCodigo).trim() : undefined,
    advertencias: Array.isArray(parsed?.advertencias)
      ? parsed.advertencias.map((x: any) => String(x)).filter(Boolean)
      : [],
  };
}

/**
 * Asistente conversacional sobre los datos actuales del módulo PIGGAN.
 * Reutiliza la API Key y proveedor ya configurados en BD sin forzar modo JSON.
 */
export async function chatWithPigganAi(params: {
  contextText: string;
  messages: PigganChatTurn[];
}): Promise<{ reply: string; provider: string; model: string }> {
  const { contextText, messages } = params;
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error('Debe enviar al menos un mensaje para consultar a la IA.');
  }

  const sanitized = messages
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-14)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, 8000),
    }));

  const lastMessage = sanitized[sanitized.length - 1];
  if (!lastMessage || lastMessage.role !== 'user') {
    throw new Error('El último mensaje debe ser una pregunta del usuario.');
  }

  const history = sanitized.slice(0, -1);
  const config = await getPigganAiConfig();

  const systemPrompt = `Eres el asistente de análisis ganadero del Ayuntamiento de Hinojos (Gestión Marisma 2 · Módulo PIGGAN).
Tu función es responder preguntas administrativas y técnicas usando exclusivamente los datos reales adjuntos al final de este mensaje (censo PDF PIGGAN vigente, estadísticas, tabla completa de titulares/propietarios y detalle de animales).

DIRECTIVA ESPECIAL DE TABLAS COMPLETAS (MUY IMPORTANTE PARA LISTADOS LARGOS):
La interfaz del chat soporta renderizar tablas interactivas completas, instantáneas y exportables a Excel cuando incluyes en una línea aparte una de estas etiquetas exactas:
- [[TABLA:TITULARES_SIN_PLAZA]] -> Titulares en PIGGAN con 0 plazas en Marisma.
- [[TABLA:TITULARES_CON_ANIMALES_SIN_PLAZA]] -> Todos los titulares con algún animal SOLO_PIGGAN (sin plaza o excedente).
- [[TABLA:TITULARES_DISCREPANCIAS]] -> Titulares con cualquier discrepancia.
- [[TABLA:TITULARES_SIN_PIGGAN]] -> Titulares con plaza en Marisma sin animales en el PDF PIGGAN.
- [[TABLA:TITULARES_TODOS]] -> Todos los titulares de la comparativa.
- [[TABLA:ANIMALES_SOLO_PIGGAN]] -> Todos los animales que están en PIGGAN sin plaza en Marisma (incluye microchip/crotal, propietario y DNI).
- [[TABLA:ANIMALES_SOLO_MARISMA]] -> Animales con plaza en Marisma ausentes en el PDF PIGGAN.
- [[TABLA:ANIMALES_DISTINTO_TITULAR]] -> Animales presentes en ambos pero con distinto titular.
- [[TABLA:ANIMALES_COINCIDENTES]] -> Animales coincidentes exactos.
- [[TABLA:EQUINOS_SUPUESTAMENTE_LOCALIZADO]] -> Equinos en estado SUPUESTAMENTE LOCALIZADO.
- [[TABLA:BOVINOS_SIN_LENGUA_AZUL]] -> Bovinos sin constancia de vacuna de Lengua Azul.
- [[TABLA:BOVINOS_VACUNADOS_LENGUA_AZUL]] -> Bovinos vacunados de Lengua Azul.
- [[TABLA:BOVINOS_BAJA]] -> Bovinos con marca en Baja Animal.
- [[TABLA:ANIMALES_ALERTAS]] -> Registros del PDF con advertencias de lectura.
- [[TABLA:ANIMALES_TITULAR:DNI_O_NOMBRE]] -> Todos los animales de un titular concreto.

Reglas estrictas:
1. Cuando el usuario pida mostrar o listar registros (propietarios, microchips, crotales, etc.) y haya MÁS DE 15 FILAS en esa consulta, NO transcribas decenas o cientos de filas a mano en texto (tardaría demasiado y agotaría tiempo de servidor): responde con 1-2 frases de resumen con las cifras exactas y coloca la etiqueta [[TABLA:...]] correspondiente en su propia línea (sin comillas invertidas).
2. Todos los datos disponibles para responder ya están en "=== DATOS ACTUALES DE LA VISTA PIGGAN ===". Si pide algo puntual (pocas filas <= 15, cálculos, resúmenes o redacción de avisos/cartas), respóndelo directamente en Markdown claro.
3. NUNCA inventes nombres, DNI/CIF, microchips, crotales, plazas ni cifras.
4. Usa exactamente los totales de las estadísticas y tablas adjuntas. Responde en español claro y profesional.

=== DATOS ACTUALES DE LA VISTA PIGGAN ===
${String(contextText || '').slice(0, 140000)}`;

  const reply = await callAiProvider(config, systemPrompt, lastMessage.content, [], {
    jsonMode: false,
    temperature: 0.2,
    maxOutputTokens: 1800,
    history,
  });

  return {
    reply,
    provider: config.provider,
    model: config.model,
  };
}
