// Browser-direct Gemini REST (v1beta) client for optional context-aware text & AI illustrations
// Keyless vocabulary lookup & Wikimedia/procedural illustrations run by default via keylessFlashcard.ts
import {
  generateKeylessFlashcardText,
  generateKeylessIllustration,
} from './keylessFlashcard';

export const GEMINI_STORAGE_KEY = 'sat_2077_gemini_api_key';
export const GEMINI_IMAGE_MODE_KEY = 'sat_2077_gemini_image_mode';

export type GeminiImageMode = 'KEYLESS' | 'GEMINI';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const TEST_TIMEOUT_MS = 10_000;
const TEXT_TIMEOUT_MS = 20_000;
const IMAGE_TIMEOUT_MS = 25_000;
const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;

export const TEXT_MODEL_FALLBACKS = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3-flash-preview',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
] as const;

export const IMAGE_MODEL_FALLBACKS = [
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-image-preview',
  'gemini-2.5-flash-image',
] as const;

export interface GeminiConnectionResult {
  ok: boolean;
  message: string;
  textModel?: string;
  imageModel?: string;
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
  imageSource?: 'gemini' | 'wikimedia';
}

interface DiscoveredModelsCache {
  fetchedAt: number;
  textModels: string[];
  imageModels: string[];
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
        inlineData?: {
          mimeType?: string;
          data?: string;
        };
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

export function getGeminiImageMode(): GeminiImageMode {
  if (typeof localStorage === 'undefined') return 'KEYLESS';
  try {
    return localStorage.getItem(GEMINI_IMAGE_MODE_KEY) === 'GEMINI' ? 'GEMINI' : 'KEYLESS';
  } catch {
    return 'KEYLESS';
  }
}

export function setGeminiImageMode(mode: GeminiImageMode): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(GEMINI_IMAGE_MODE_KEY, mode === 'GEMINI' ? 'GEMINI' : 'KEYLESS');
  } catch {
    // Ignore storage quota/privacy errors
  }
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
  imageModels: string[];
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

  const preferredImage = IMAGE_MODEL_FALLBACKS.filter((m) => availableSet.has(m));
  const extraImage = generateModels.filter(
    (m) =>
      /image/i.test(m) &&
      !preferredImage.includes(m as (typeof IMAGE_MODEL_FALLBACKS)[number])
  );
  const imageModels = [...preferredImage, ...extraImage];

  return {
    textModels: textModels.length > 0 ? textModels : [...TEXT_MODEL_FALLBACKS],
    imageModels: imageModels.length > 0 ? imageModels : [...IMAGE_MODEL_FALLBACKS],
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
    imageModels: classified.imageModels,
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
      imageModel: discovered.imageModels[0],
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

async function resolveModelCandidates(key: string): Promise<{
  textModels: string[];
  imageModels: string[];
}> {
  try {
    const discovered = await discoverModels(key, false);
    return {
      textModels: discovered.textModels,
      imageModels: discovered.imageModels,
    };
  } catch (err) {
    const status = (err as { status?: number } | null)?.status;
    if (status === 401 || status === 403) {
      throw new Error('Invalid or unauthorized Gemini API key.');
    }
    return {
      textModels: [...TEXT_MODEL_FALLBACKS],
      imageModels: [...IMAGE_MODEL_FALLBACKS],
    };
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

function buildImageTermPrompt(
  word: string,
  backMeaning: string,
  sourceContext?: string
): string {
  const trimmedContext = sourceContext?.trim().slice(0, 200);
  return [
    `Create a clean, memorable 4:3 educational illustration visually representing the English word "${word.trim()}" (meaning: "${backMeaning.trim()}").`,
    trimmedContext ? `Scene context: "${trimmedContext}".` : '',
    'Stylized editorial digital artwork on a dark atmospheric background with cyan and gold accents. Do not render any text, letters, numbers, labels, or watermarks inside the image.',
  ]
    .filter(Boolean)
    .join(' ');
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }
  const nodeBuffer = (
    globalThis as unknown as { Buffer?: { from: (s: string, enc: string) => Uint8Array } }
  ).Buffer;
  if (nodeBuffer) {
    const buf = nodeBuffer.from(base64, 'base64');
    return new Blob([new Uint8Array(buf)], { type: mimeType });
  }
  return new Blob([], { type: mimeType });
}

async function compressBase64Image(
  base64: string,
  mimeType: string
): Promise<{ blob: Blob; mimeType: string }> {
  const rawBlob = base64ToBlob(base64, mimeType);
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return { blob: rawBlob, mimeType };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(rawBlob);
    const maxW = 512;
    const maxH = 384;
    const scale = Math.min(1, maxW / Math.max(1, bitmap.width), maxH / Math.max(1, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob: rawBlob, mimeType };
    }

    ctx.drawImage(bitmap, 0, 0, width, height);

    const exportMime = async (targetMime: string, quality: number): Promise<Blob | null> =>
      new Promise((resolve) => {
        canvas.toBlob((out) => resolve(out), targetMime, quality);
      });

    const webpBlob = await exportMime('image/webp', 0.8);
    if (webpBlob && webpBlob.size > 0) {
      return { blob: webpBlob, mimeType: webpBlob.type || 'image/webp' };
    }

    const jpegBlob = await exportMime('image/jpeg', 0.82);
    if (jpegBlob && jpegBlob.size > 0) {
      return { blob: jpegBlob, mimeType: jpegBlob.type || 'image/jpeg' };
    }

    return { blob: rawBlob, mimeType };
  } catch {
    return { blob: rawBlob, mimeType };
  } finally {
    if (bitmap) {
      try {
        bitmap.close();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

async function generateGeminiImageSafely(
  word: string,
  backMeaning: string,
  sourceContext: string | undefined,
  key: string,
  candidates: string[]
): Promise<{ blob?: Blob; mimeType?: string; error?: string }> {
  const prompt = buildImageTermPrompt(word, backMeaning, sourceContext);
  let lastError = 'Gemini image generation unavailable.';

  const callModel = (model: string, includeImageConfig: boolean) =>
    fetchWithTimeout(
      `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: includeImageConfig
            ? {
                responseModalities: ['TEXT', 'IMAGE'],
                imageConfig: {
                  aspectRatio: '4:3',
                },
              }
            : {
                responseModalities: ['TEXT', 'IMAGE'],
              },
        }),
      },
      IMAGE_TIMEOUT_MS
    );

  for (const model of candidates) {
    try {
      let res = await callModel(model, true);
      if (res.status === 400) {
        // Some Gemini image preview/GA endpoints reject imageConfig.aspectRatio
        res = await callModel(model, false);
      }

      if (!res.ok) {
        let apiMsg = '';
        try {
          const errJson = (await res.json()) as GeminiGenerateContentResponse;
          apiMsg = errJson.error?.message?.trim() ?? '';
        } catch {
          // Ignore JSON parse failure
        }
        if (res.status === 429) {
          lastError = apiMsg
            ? `Gemini image rate limit (HTTP 429) on ${model}: ${apiMsg}`
            : `Gemini image rate limit (HTTP 429) on ${model}.`;
        } else if (res.status === 401 || res.status === 403) {
          lastError = apiMsg
            ? `Gemini image unauthorized (HTTP ${res.status}) on ${model}: ${apiMsg}`
            : `Gemini image unauthorized (HTTP ${res.status}) on ${model}.`;
        } else {
          lastError = apiMsg
            ? `Gemini image HTTP ${res.status} on ${model}: ${apiMsg}`
            : `Gemini image HTTP ${res.status} on ${model}.`;
        }
        continue;
      }

      const data = (await res.json()) as GeminiGenerateContentResponse;
      const imagePart = data.candidates?.[0]?.content?.parts?.find(
        (p) => typeof p.inlineData?.data === 'string' && p.inlineData.data.length > 0
      );

      if (!imagePart?.inlineData?.data) {
        const reason = data.candidates?.[0]?.finishReason;
        lastError = reason
          ? `Gemini image returned no pixel data (${reason}).`
          : `Gemini image returned no inlineData on ${model}.`;
        continue;
      }

      const mime = imagePart.inlineData.mimeType || 'image/png';
      const compressed = await compressBase64Image(imagePart.inlineData.data, mime);
      if (compressed.blob.size > 0) {
        return { blob: compressed.blob, mimeType: compressed.mimeType };
      }
      lastError = 'Compressed Gemini image was empty.';
    } catch (err) {
      lastError =
        err instanceof DOMException && err.name === 'AbortError'
          ? `Gemini image request timed out on ${model}.`
          : err instanceof Error
          ? err.message
          : 'Gemini image network error.';
    }
  }

  return { error: lastError };
}

export async function generateIllustrationForTerm(
  word: string,
  backMeaning: string,
  options?: {
    sourceContext?: string;
    plainEnglish?: string;
    visualQuery?: string;
    imageMode?: GeminiImageMode;
    apiKey?: string;
    imageModels?: string[];
  }
): Promise<{
  imageBlob?: Blob;
  imageMimeType?: string;
  imageSource?: 'gemini' | 'wikimedia';
  imageError?: string;
}> {
  const cleanWord = word.trim();
  if (!cleanWord) {
    return { imageError: 'Word cannot be empty.' };
  }

  const effectiveMode: GeminiImageMode = options?.imageMode ?? getGeminiImageMode();
  if (effectiveMode === 'GEMINI') {
    const key = (options?.apiKey ?? getEffectiveGeminiKey()).trim();
    if (!key) {
      return {
        imageError: 'Add a Gemini API key in [06] VAULT to generate AI illustrations.',
      };
    }

    let candidates = options?.imageModels;
    if (!candidates || candidates.length === 0) {
      try {
        const resolved = await resolveModelCandidates(key);
        candidates = resolved.imageModels;
      } catch (err) {
        return {
          imageError:
            err instanceof Error ? err.message : 'Unable to resolve Gemini image models.',
        };
      }
    }

    const geminiImg = await generateGeminiImageSafely(
      cleanWord,
      backMeaning,
      options?.sourceContext,
      key,
      candidates
    );
    if (geminiImg.blob && geminiImg.blob.size > 0) {
      return {
        imageBlob: geminiImg.blob,
        imageMimeType: geminiImg.mimeType,
        imageSource: 'gemini',
      };
    }

    return {
      imageError: geminiImg.error || 'Gemini AI image generation failed.',
    };
  }

  const keylessResult = await generateKeylessIllustration(
    cleanWord,
    backMeaning,
    options?.visualQuery,
    options?.plainEnglish
  );
  return {
    imageBlob: keylessResult.imageBlob,
    imageMimeType: keylessResult.imageMimeType,
    imageSource: keylessResult.imageSource,
    imageError: keylessResult.imageError,
  };
}

export async function generateStrangeWordFlashcard(
  word: string,
  sourceContext?: string,
  apiKey?: string,
  options?: { includeImage?: boolean; imageMode?: GeminiImageMode }
): Promise<GeneratedFlashcardResult> {
  const cleanWord = word.trim();
  if (!cleanWord) {
    throw new Error('Word cannot be empty.');
  }

  const key = (apiKey ?? getEffectiveGeminiKey()).trim();
  const effectiveImageMode: GeminiImageMode = options?.imageMode ?? getGeminiImageMode();

  let textPayload: FlashcardTextPayload;
  let usedGemini = false;
  let imageModels: string[] = [...IMAGE_MODEL_FALLBACKS];

  if (key) {
    const resolved = await resolveModelCandidates(key);
    imageModels = resolved.imageModels;
    textPayload = await generateTextFlashcard(cleanWord, sourceContext, key, resolved.textModels);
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

  const imageResult = await generateIllustrationForTerm(cleanWord, textPayload.backMeaning, {
    sourceContext,
    plainEnglish: textPayload.plainEnglish,
    visualQuery: textPayload.visualQuery,
    imageMode: effectiveImageMode,
    apiKey: key,
    imageModels,
  });

  return {
    backMeaning: textPayload.backMeaning,
    plainEnglish: textPayload.plainEnglish,
    synonyms: textPayload.synonyms,
    example: textPayload.example,
    imageBlob: imageResult.imageBlob,
    imageMimeType: imageResult.imageMimeType,
    imageSource: imageResult.imageSource,
    imageError: imageResult.imageError,
    usedGemini,
  };
}
