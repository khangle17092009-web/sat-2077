// Browser-direct Gemini REST (v1beta) client for optional context-aware text
// Illustrations and default vocabulary lookup run 100% keyless via keylessFlashcard.ts
import {
  generateKeylessFlashcardText,
  generateKeylessIllustration,
} from './keylessFlashcard';

export const GEMINI_STORAGE_KEY = 'sat_2077_gemini_api_key';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const TEST_TIMEOUT_MS = 10_000;
const TEXT_TIMEOUT_MS = 20_000;
const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;

export const TEXT_MODEL_FALLBACKS = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3-flash-preview',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
] as const;

export interface GeminiConnectionResult {
  ok: boolean;
  message: string;
  textModel?: string;
  modelCount?: number;
}

export interface FlashcardTextPayload {
  backMeaning: string;
  plainEnglish?: string;
  synonyms: string;
  example: string;
  visualQuery?: string;
}

export interface GeneratedFlashcardResult {
  backMeaning: string;
  plainEnglish?: string;
  synonyms: string;
  example: string;
  imageBlob?: Blob;
  imageMimeType?: string;
  imageError?: string;
  usedGemini?: boolean;
  imageSource?: 'wikimedia' | 'procedural';
}

interface DiscoveredModelsCache {
  fetchedAt: number;
  textModels: string[];
  modelCount: number;
}

interface GeminiModelListResponse {
  models?: Array<{
    name?: string;
    supportedGenerationMethods?: string[];
  }>;
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

const modelCache = new Map<string, DiscoveredModelsCache>();

function getEnvGeminiKey(): string {
  try {
    return (import.meta.env?.VITE_GEMINI_API_KEY ?? '').trim();
  } catch {
    return '';
  }
}

export function getStoredGeminiKey(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    return (localStorage.getItem(GEMINI_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function setStoredGeminiKey(key: string): void {
  if (typeof localStorage === 'undefined') return;
  const clean = key.trim();
  try {
    if (!clean) {
      localStorage.removeItem(GEMINI_STORAGE_KEY);
    } else {
      localStorage.setItem(GEMINI_STORAGE_KEY, clean);
    }
  } catch {
    // Ignore storage quota/privacy errors
  }
}

export function clearStoredGeminiKey(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(GEMINI_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getEffectiveGeminiKey(): string {
  return getStoredGeminiKey() || getEnvGeminiKey();
}

export function hasGeminiKey(): boolean {
  return Boolean(getEffectiveGeminiKey());
}

export function isUsingEnvGeminiKey(): boolean {
  return !getStoredGeminiKey() && Boolean(getEnvGeminiKey());
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timerId = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    globalThis.clearTimeout(timerId);
  }
}

function normalizeModelName(rawName: string): string {
  return rawName.replace(/^models\//i, '').trim();
}

function classifyDiscoveredModels(data: GeminiModelListResponse): {
  textModels: string[];
  modelCount: number;
} {
  const generateModels = (data.models ?? [])
    .filter((m) => m.name && m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => normalizeModelName(m.name!))
    .filter(Boolean);

  const availableSet = new Set(generateModels);

  const preferredText = TEXT_MODEL_FALLBACKS.filter((m) => availableSet.has(m));
  const extraFlashText = generateModels.filter(
    (m) =>
      /flash/i.test(m) &&
      !/image|tts|live|robotics|embedding|aqa/i.test(m) &&
      !preferredText.includes(m as (typeof TEXT_MODEL_FALLBACKS)[number])
  );
  const textModels = [...preferredText, ...extraFlashText];

  return {
    textModels: textModels.length > 0 ? textModels : [...TEXT_MODEL_FALLBACKS],
    modelCount: generateModels.length,
  };
}

async function discoverModels(
  key: string,
  forceRefresh = false
): Promise<DiscoveredModelsCache> {
  const cached = modelCache.get(key);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < MODEL_CACHE_TTL_MS) {
    return cached;
  }

  const res = await fetchWithTimeout(
    `${GEMINI_API_BASE}/models?pageSize=100`,
    {
      method: 'GET',
      headers: {
        'x-goog-api-key': key,
      },
    },
    TEST_TIMEOUT_MS
  );

  if (!res.ok) {
    const err = new Error(`HTTP_${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  const json = (await res.json()) as GeminiModelListResponse;
  const classified = classifyDiscoveredModels(json);
  const entry: DiscoveredModelsCache = {
    fetchedAt: Date.now(),
    textModels: classified.textModels,
    modelCount: classified.modelCount,
  };
  modelCache.set(key, entry);
  return entry;
}

export async function testGeminiConnection(apiKey?: string): Promise<GeminiConnectionResult> {
  const key = (apiKey ?? getEffectiveGeminiKey()).trim();
  if (!key) {
    return {
      ok: false,
      message: 'Please enter a Gemini API key first.',
    };
  }

  try {
    const discovered = await discoverModels(key, true);
    if (discovered.modelCount === 0) {
      return {
        ok: false,
        message: 'Connected to Gemini, but no generateContent models are available for this key.',
      };
    }

    return {
      ok: true,
      message: `Connected (${discovered.modelCount} models available).`,
      textModel: discovered.textModels[0],
      modelCount: discovered.modelCount,
    };
  } catch (err) {
    const status = (err as { status?: number } | null)?.status;
    if (status === 400 || status === 401 || status === 403) {
      return {
        ok: false,
        message: 'Invalid or unauthorized Gemini API key.',
      };
    }
    if (status === 429) {
      return {
        ok: false,
        message: 'Rate limited — key is valid, but quota is currently exceeded.',
      };
    }
    if (typeof status === 'number') {
      return {
        ok: false,
        message: `Gemini API returned HTTP ${status}.`,
      };
    }
    return {
      ok: false,
      message: 'Network error or timeout reaching Gemini API.',
    };
  }
}

export function parseFlashcardJson(rawText: string): FlashcardTextPayload {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) {
    throw new Error('Empty response from Gemini model.');
  }

  const parsed = JSON.parse(cleaned) as {
    backMeaning?: unknown;
    plainEnglish?: unknown;
    synonyms?: unknown;
    example?: unknown;
    visualQuery?: unknown;
  };

  if (typeof parsed.backMeaning !== 'string' || !parsed.backMeaning.trim()) {
    throw new Error('Missing Vietnamese meaning in Gemini response JSON.');
  }

  let synonyms = '';
  if (Array.isArray(parsed.synonyms)) {
    synonyms = parsed.synonyms
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((item) => item.trim())
      .join(', ');
  } else if (typeof parsed.synonyms === 'string') {
    synonyms = parsed.synonyms.trim();
  }

  const plainEnglish =
    typeof parsed.plainEnglish === 'string' ? parsed.plainEnglish.trim() || undefined : undefined;
  const example = typeof parsed.example === 'string' ? parsed.example.trim() : '';
  const visualQuery = typeof parsed.visualQuery === 'string' ? parsed.visualQuery.trim() : undefined;

  return {
    backMeaning: parsed.backMeaning.trim(),
    plainEnglish,
    synonyms,
    example,
    visualQuery: visualQuery || undefined,
  };
}

function buildTextFlashcardPrompt(word: string, sourceContext?: string): string {
  const trimmedContext = sourceContext?.trim().slice(0, 500);
  const contextBlock = trimmedContext
    ? `Study passage/sentence context:\n"""\n${trimmedContext}\n"""`
    : 'No surrounding sentence context was provided; focus on the primary academic Digital SAT sense.';

  return [
    'You are a Digital SAT verbal tutor helping a Vietnamese high school student build study terms.',
    `Target word or phrase: "${word.trim()}"`,
    contextBlock,
    'Return ONLY a JSON object with keys:',
    '- "backMeaning": concise, natural Vietnamese meaning tailored specifically to the context above, prefixed with part of speech like "(v.)", "(adj.)", "(n.)", "(adv.)", or "(phrase)".',
    '- "plainEnglish": 1 short, easy-to-understand plain English explanation (under 15 words) using simple everyday words.',
    '- "synonyms": 2 to 4 simpler, everyday English synonyms in a single concise string.',
    '- "example": 1 clear academic SAT-style English example sentence using the target word in the same sense as the context.',
    '- "visualQuery": 2 to 4 concrete English nouns describing a tangible photo/scene representing the concept (e.g. "hourglass sand" for ephemeral).',
  ].join('\n\n');
}

async function resolveTextModelCandidates(key: string): Promise<string[]> {
  try {
    const discovered = await discoverModels(key, false);
    return discovered.textModels;
  } catch (err) {
    const status = (err as { status?: number } | null)?.status;
    if (status === 401 || status === 403) {
      throw new Error('Invalid or unauthorized Gemini API key.');
    }
    return [...TEXT_MODEL_FALLBACKS];
  }
}

async function generateTextFlashcard(
  word: string,
  sourceContext: string | undefined,
  key: string,
  candidates: string[]
): Promise<FlashcardTextPayload> {
  const prompt = buildTextFlashcardPrompt(word, sourceContext);
  let lastError = 'Gemini could not generate the study term.';

  for (const model of candidates) {
    try {
      const res = await fetchWithTimeout(
        `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': key,
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.3,
              responseMimeType: 'application/json',
              responseSchema: {
                type: 'OBJECT',
                properties: {
                  backMeaning: { type: 'STRING' },
                  plainEnglish: { type: 'STRING' },
                  synonyms: { type: 'STRING' },
                  example: { type: 'STRING' },
                  visualQuery: { type: 'STRING' },
                },
                required: ['backMeaning', 'synonyms', 'example'],
              },
            },
          }),
        },
        TEXT_TIMEOUT_MS
      );

      if (res.status === 401 || res.status === 403) {
        throw new Error('Invalid or unauthorized Gemini API key.');
      }

      if (res.status === 404 || res.status === 400) {
        lastError = `Model ${model} unavailable (HTTP ${res.status}).`;
        continue;
      }

      if (res.status === 429) {
        lastError = 'Gemini API rate limit reached. Try again shortly.';
        continue;
      }

      if (!res.ok) {
        lastError = `Gemini API returned HTTP ${res.status}.`;
        continue;
      }

      const data = (await res.json()) as GeminiGenerateContentResponse;
      const rawText =
        data.candidates?.[0]?.content?.parts?.find((p) => typeof p.text === 'string')?.text ?? '';

      return parseFlashcardJson(rawText);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error';
      if (/unauthorized|invalid.*key/i.test(message)) {
        throw err;
      }
      lastError =
        err instanceof DOMException && err.name === 'AbortError'
          ? 'Gemini text request timed out.'
          : message;
    }
  }

  throw new Error(lastError);
}

export async function generateStrangeWordFlashcard(
  word: string,
  sourceContext?: string,
  apiKey?: string,
  options?: { includeImage?: boolean }
): Promise<GeneratedFlashcardResult> {
  const cleanWord = word.trim();
  if (!cleanWord) {
    throw new Error('Word cannot be empty.');
  }

  const key = (apiKey ?? getEffectiveGeminiKey()).trim();

  let textPayload: FlashcardTextPayload;
  let usedGemini = false;

  if (key) {
    const textModels = await resolveTextModelCandidates(key);
    textPayload = await generateTextFlashcard(cleanWord, sourceContext, key, textModels);
    usedGemini = true;
  } else {
    textPayload = await generateKeylessFlashcardText(cleanWord, sourceContext);
  }

  const includeImage = options?.includeImage !== false;
  if (!includeImage) {
    return {
      backMeaning: textPayload.backMeaning,
      plainEnglish: textPayload.plainEnglish,
      synonyms: textPayload.synonyms,
      example: textPayload.example,
      usedGemini,
    };
  }

  // Always generate illustrations 100% keyless (Wikimedia thumbnail -> procedural graphic)
  const imageResult = await generateKeylessIllustration(
    cleanWord,
    textPayload.backMeaning,
    textPayload.visualQuery
  );

  return {
    backMeaning: textPayload.backMeaning,
    plainEnglish: textPayload.plainEnglish,
    synonyms: textPayload.synonyms,
    example: textPayload.example,
    imageBlob: imageResult.imageBlob,
    imageMimeType: imageResult.imageMimeType,
    imageSource: imageResult.imageSource,
    usedGemini,
  };
}
