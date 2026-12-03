// Browser-direct Gemini REST (v1beta) client for SAT://2077 AI Flashcards & Illustrations

export const GEMINI_STORAGE_KEY = 'sat_2077_gemini_api_key';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const TEST_TIMEOUT_MS = 10_000;
const TEXT_TIMEOUT_MS = 20_000;
const IMAGE_TIMEOUT_MS = 25_000;
const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_IMAGE_WIDTH = 512;
const MAX_IMAGE_HEIGHT = 384;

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
  synonyms: string;
  example: string;
}

export interface GeneratedFlashcardResult {
  backMeaning: string;
  synonyms: string;
  example: string;
  imageBlob?: Blob;
  imageMimeType?: string;
  imageError?: string;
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
      !/embedding|aqa/i.test(m) &&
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
    synonyms?: unknown;
    example?: unknown;
  };

  if (typeof parsed.backMeaning !== 'string' || !parsed.backMeaning.trim()) {
    throw new Error('Missing Vietnamese meaning in Gemini flashcard JSON.');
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

  const example = typeof parsed.example === 'string' ? parsed.example.trim() : '';

  return {
    backMeaning: parsed.backMeaning.trim(),
    synonyms,
    example,
  };
}

function buildTextFlashcardPrompt(word: string, sourceContext?: string): string {
  const trimmedContext = sourceContext?.trim().slice(0, 500);
  const contextBlock = trimmedContext
    ? `Study passage/sentence context:\n"""\n${trimmedContext}\n"""`
    : 'No surrounding sentence context was provided; focus on the primary academic Digital SAT sense.';

  return [
    'You are a Digital SAT verbal tutor helping a Vietnamese high school student build vocabulary flashcards.',
    `Target word or phrase: "${word.trim()}"`,
    contextBlock,
    'Return ONLY a JSON object with keys:',
    '- "backMeaning": concise, natural Vietnamese meaning tailored specifically to the context above, prefixed with part of speech like "(v.)", "(adj.)", "(n.)", "(adv.)", or "(phrase)".',
    '- "synonyms": 2 to 4 SAT-relevant English synonyms or a short memory tip in a single concise string.',
    '- "example": 1 clear academic SAT-style English example sentence using the target word in the same sense as the context.',
  ].join('\n\n');
}

function buildImageFlashcardPrompt(
  word: string,
  backMeaning: string,
  sourceContext?: string
): string {
  const trimmedContext = sourceContext?.trim().slice(0, 260);
  return [
    `Create a clean, memorable, editorial illustration representing the vocabulary concept "${word.trim()}" (${backMeaning}).`,
    trimmedContext ? `Visual scene inspiration from study context: "${trimmedContext}".` : '',
    'Style: crisp modern digital illustration, atmospheric lighting, clear central visual metaphor, NO text, NO letters, NO words, NO watermarks.',
  ]
    .filter(Boolean)
    .join(' ');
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
  let lastError = 'Gemini could not generate the flashcard.';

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
                  synonyms: { type: 'STRING' },
                  example: { type: 'STRING' },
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

function base64ToBlob(base64Data: string, mimeType: string): Blob {
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

async function compressBase64Image(
  base64Data: string,
  mimeType: string
): Promise<{ blob: Blob; mimeType: string }> {
  const safeMime = mimeType && mimeType.startsWith('image/') ? mimeType : 'image/png';

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    const rawBlob = base64ToBlob(base64Data, safeMime);
    return { blob: rawBlob, mimeType: safeMime };
  }

  const dataUrl = `data:${safeMime};base64,${base64Data}`;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    const timer = globalThis.setTimeout(() => {
      reject(new Error('Image decode timeout'));
    }, 10_000);
    el.onload = () => {
      globalThis.clearTimeout(timer);
      resolve(el);
    };
    el.onerror = () => {
      globalThis.clearTimeout(timer);
      reject(new Error('Failed to decode generated image'));
    };
    el.src = dataUrl;
  });

  const naturalWidth = Math.max(1, img.naturalWidth || MAX_IMAGE_WIDTH);
  const naturalHeight = Math.max(1, img.naturalHeight || MAX_IMAGE_HEIGHT);
  const scale = Math.min(1, MAX_IMAGE_WIDTH / naturalWidth, MAX_IMAGE_HEIGHT / naturalHeight);
  const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
  const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const rawBlob = base64ToBlob(base64Data, safeMime);
    return { blob: rawBlob, mimeType: safeMime };
  }

  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const webpBlob = await canvasToBlob(canvas, 'image/webp', 0.8);
  if (webpBlob && webpBlob.size > 0 && webpBlob.type === 'image/webp') {
    return { blob: webpBlob, mimeType: 'image/webp' };
  }

  const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', 0.82);
  if (jpegBlob && jpegBlob.size > 0) {
    return { blob: jpegBlob, mimeType: jpegBlob.type || 'image/jpeg' };
  }

  const rawBlob = base64ToBlob(base64Data, safeMime);
  return { blob: rawBlob, mimeType: safeMime };
}

async function generateImageIllustrationSafely(
  word: string,
  backMeaning: string,
  sourceContext: string | undefined,
  key: string,
  candidates: string[]
): Promise<{ imageBlob?: Blob; imageMimeType?: string; imageError?: string }> {
  const imagePrompt = buildImageFlashcardPrompt(word, backMeaning, sourceContext);
  let lastReason = 'No image model returned an illustration.';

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
            contents: [{ role: 'user', parts: [{ text: imagePrompt }] }],
            generationConfig: {
              responseModalities: ['TEXT', 'IMAGE'],
              imageConfig: { aspectRatio: '4:3' },
            },
          }),
        },
        IMAGE_TIMEOUT_MS
      );

      if (res.status === 403) {
        lastReason = 'Image generation forbidden (403)';
        continue;
      }
      if (res.status === 404 || res.status === 400) {
        lastReason = `Image model ${model} unavailable (${res.status})`;
        continue;
      }
      if (res.status === 429) {
        lastReason = 'Image quota exceeded (429)';
        continue;
      }
      if (!res.ok) {
        lastReason = `Image HTTP ${res.status}`;
        continue;
      }

      const data = (await res.json()) as GeminiGenerateContentResponse;
      const firstCandidate = data.candidates?.[0];
      if (firstCandidate?.finishReason === 'SAFETY') {
        lastReason = 'Filtered by safety policy';
        continue;
      }

      const imagePart = firstCandidate?.content?.parts?.find(
        (p) => p.inlineData?.data && p.inlineData.data.length > 0
      );
      if (!imagePart?.inlineData?.data) {
        lastReason = 'Model returned no image payload';
        continue;
      }

      const compressed = await compressBase64Image(
        imagePart.inlineData.data,
        imagePart.inlineData.mimeType ?? 'image/png'
      );
      return {
        imageBlob: compressed.blob,
        imageMimeType: compressed.mimeType,
      };
    } catch (err) {
      lastReason =
        err instanceof DOMException && err.name === 'AbortError'
          ? 'Image request timed out'
          : err instanceof Error
          ? err.message
          : 'Image generation error';
    }
  }

  return { imageError: lastReason };
}

export async function generateStrangeWordFlashcard(
  word: string,
  sourceContext?: string,
  apiKey?: string
): Promise<GeneratedFlashcardResult> {
  const cleanWord = word.trim();
  if (!cleanWord) {
    throw new Error('Word cannot be empty.');
  }

  const key = (apiKey ?? getEffectiveGeminiKey()).trim();
  if (!key) {
    throw new Error('Gemini API key is missing.');
  }

  const { textModels, imageModels } = await resolveModelCandidates(key);
  const textPayload = await generateTextFlashcard(cleanWord, sourceContext, key, textModels);
  const imageResult = await generateImageIllustrationSafely(
    cleanWord,
    textPayload.backMeaning,
    sourceContext,
    key,
    imageModels
  );

  return {
    backMeaning: textPayload.backMeaning,
    synonyms: textPayload.synonyms,
    example: textPayload.example,
    imageBlob: imageResult.imageBlob,
    imageMimeType: imageResult.imageMimeType,
    imageError: imageResult.imageError,
  };
}
