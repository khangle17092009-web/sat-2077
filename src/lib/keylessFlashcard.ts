// 100% Keyless Dictionary, Simpler Synonyms & Illustration Engine for SAT://2077 Study Sets

const DICT_TIMEOUT_MS = 5_500;
const WIKI_SEARCH_TIMEOUT_MS = 5_500;
const WIKI_IMAGE_TIMEOUT_MS = 6_500;
const MAX_IMAGE_WIDTH = 512;
const MAX_IMAGE_HEIGHT = 384;

export interface KeylessTextResult {
  backMeaning: string;
  plainEnglish: string;
  synonyms: string;
  example: string;
  visualQuery: string;
  source: 'dictionary' | 'helper' | 'context';
}

export interface KeylessImageResult {
  imageBlob?: Blob;
  imageMimeType?: string;
  imageSource?: 'wikimedia';
  imageError?: string;
}

interface AcademicHelperEntry {
  posAbbr: string;
  viMeaning: string;
  plainEnglish: string;
  synonyms: string;
  example?: string;
}

const ACADEMIC_HELPER_MAP: Record<string, AcademicHelperEntry> = {
  ephemeral: {
    posAbbr: 'adj.',
    viMeaning: 'ngắn ngủi, chóng tàn',
    plainEnglish: 'Lasting for only a very short time.',
    synonyms: 'short-lived, brief, temporary, fleeting',
    example: 'Fame on social media is often ephemeral.',
  },
  transient: {
    posAbbr: 'adj.',
    viMeaning: 'tạm thời, thoáng qua',
    plainEnglish: 'Lasting only briefly; not permanent.',
    synonyms: 'temporary, brief, passing, short-lived',
  },
  fleeting: {
    posAbbr: 'adj.',
    viMeaning: 'thoáng qua, ngắn ngủi',
    plainEnglish: 'Passing quickly and lasting a very short time.',
    synonyms: 'brief, quick, short-lived, passing',
  },
  mitigate: {
    posAbbr: 'v.',
    viMeaning: 'làm giảm nhẹ, làm dịu bớt',
    plainEnglish: 'To make something less harmful, severe, or painful.',
    synonyms: 'reduce, ease, soften, lessen',
    example: 'Planting trees helps mitigate urban heat.',
  },
  alleviate: {
    posAbbr: 'v.',
    viMeaning: 'làm dịu đi, giảm bớt',
    plainEnglish: 'To make pain or a problem less severe.',
    synonyms: 'ease, relieve, reduce, lessen',
  },
  ambiguous: {
    posAbbr: 'adj.',
    viMeaning: 'mơ hồ, không rõ ràng',
    plainEnglish: 'Open to more than one meaning; unclear.',
    synonyms: 'unclear, vague, uncertain, confusing',
  },
  equivocal: {
    posAbbr: 'adj.',
    viMeaning: 'lập lờ, nước đôi',
    plainEnglish: 'Unclear or uncertain, often on purpose.',
    synonyms: 'unclear, vague, uncertain, mixed',
  },
  bolster: {
    posAbbr: 'v.',
    viMeaning: 'củng cố, tăng cường',
    plainEnglish: 'To support, strengthen, or improve something.',
    synonyms: 'strengthen, support, boost, back up',
  },
  corroborate: {
    posAbbr: 'v.',
    viMeaning: 'xác nhận, chứng thực',
    plainEnglish: 'To confirm or support a statement with new evidence.',
    synonyms: 'confirm, back up, support, verify',
  },
  substantiate: {
    posAbbr: 'v.',
    viMeaning: 'chứng minh, làm rõ bằng chứng cứ',
    plainEnglish: 'To show that a claim is true using solid proof.',
    synonyms: 'prove, confirm, support, back up',
  },
  pragmatic: {
    posAbbr: 'adj.',
    viMeaning: 'thực tế, thực dụng',
    plainEnglish: 'Focused on practical results rather than theory.',
    synonyms: 'practical, realistic, sensible, down-to-earth',
  },
  tenacious: {
    posAbbr: 'adj.',
    viMeaning: 'kiên trì, bền bỉ',
    plainEnglish: 'Refusing to give up; holding on firmly.',
    synonyms: 'persistent, determined, steady, stubborn',
  },
  resilient: {
    posAbbr: 'adj.',
    viMeaning: 'kiên cường, hồi phục nhanh',
    plainEnglish: 'Able to recover quickly from difficulties.',
    synonyms: 'tough, strong, adaptable, hardy',
  },
  ameliorate: {
    posAbbr: 'v.',
    viMeaning: 'cải thiện, làm tốt hơn',
    plainEnglish: 'To make a bad or difficult situation better.',
    synonyms: 'improve, ease, help, fix',
  },
  ubiquitous: {
    posAbbr: 'adj.',
    viMeaning: 'có mặt ở khắp mọi nơi',
    plainEnglish: 'Found or seeming to be everywhere at once.',
    synonyms: 'everywhere, widespread, common, universal',
  },
  disparate: {
    posAbbr: 'adj.',
    viMeaning: 'khác biệt hoàn toàn',
    plainEnglish: 'Very different from one another and hard to compare.',
    synonyms: 'different, varied, separate, distinct',
  },
  obscure: {
    posAbbr: 'adj.',
    viMeaning: 'mờ mịt, ít người biết đến',
    plainEnglish: 'Not well known or hard to understand clearly.',
    synonyms: 'unclear, hidden, unknown, vague',
  },
  lucid: {
    posAbbr: 'adj.',
    viMeaning: 'minh bạch, dễ hiểu',
    plainEnglish: 'Expressed clearly and easy to understand.',
    synonyms: 'clear, simple, readable, plain',
  },
  proliferate: {
    posAbbr: 'v.',
    viMeaning: 'sinh sôi nảy nở, tăng nhanh',
    plainEnglish: 'To increase or spread rapidly in number.',
    synonyms: 'multiply, grow, spread, expand',
  },
  disseminate: {
    posAbbr: 'v.',
    viMeaning: 'phổ biến, truyền bá rộng rãi',
    plainEnglish: 'To spread information or ideas widely.',
    synonyms: 'spread, share, distribute, broadcast',
  },
  venerate: {
    posAbbr: 'v.',
    viMeaning: 'tôn kính, sùng bái',
    plainEnglish: 'To feel or show deep respect for someone or something.',
    synonyms: 'respect, honor, admire, value',
  },
  exonerate: {
    posAbbr: 'v.',
    viMeaning: 'minh oan, miễn tội',
    plainEnglish: 'To clear someone from blame or wrongdoing.',
    synonyms: 'clear, free, excuse, acquit',
  },
  obfuscate: {
    posAbbr: 'v.',
    viMeaning: 'làm tối nghĩa, gây khó hiểu',
    plainEnglish: 'To intentionally make something unclear or confusing.',
    synonyms: 'confuse, blur, hide, cloud',
  },
  admonition: {
    posAbbr: 'n.',
    viMeaning: 'lời khiển trách, lời cảnh báo nhẹ',
    plainEnglish: 'A firm warning or gentle scolding about behavior.',
    synonyms: 'warning, advice, caution, scolding',
  },
  superficial: {
    posAbbr: 'adj.',
    viMeaning: 'hời hợt, bề ngoài',
    plainEnglish: 'Existing only on the surface; lacking depth.',
    synonyms: 'shallow, surface, slight, skin-deep',
  },
  'high-stakes': {
    posAbbr: 'adj.',
    viMeaning: 'có tính quyết định cao, nhiều rủi ro',
    plainEnglish: 'Involving serious risk or very important consequences.',
    synonyms: 'risky, critical, major, high-risk',
  },
  eloquent: {
    posAbbr: 'adj.',
    viMeaning: 'hùng biện, lưu loát và thuyết phục',
    plainEnglish: 'Fluent, clear, and persuasive in speaking or writing.',
    synonyms: 'fluent, expressive, persuasive, clear',
  },
  candid: {
    posAbbr: 'adj.',
    viMeaning: 'thẳng thắn, chân thật',
    plainEnglish: 'Truthful and direct, even when it is difficult.',
    synonyms: 'honest, direct, open, frank',
  },
  undermine: {
    posAbbr: 'v.',
    viMeaning: 'làm suy yếu, phá ngầm',
    plainEnglish: 'To gradually weaken someone or something.',
    synonyms: 'weaken, hurt, damage, undercut',
  },
  refute: {
    posAbbr: 'v.',
    viMeaning: 'bác bỏ, chứng minh là sai',
    plainEnglish: 'To prove that a statement or claim is false.',
    synonyms: 'disprove, reject, deny, counter',
  },
  nuance: {
    posAbbr: 'n.',
    viMeaning: 'sắc thái tinh tế',
    plainEnglish: 'A small, subtle difference in meaning or tone.',
    synonyms: 'detail, shade, subtlety, hint',
  },
  prevalent: {
    posAbbr: 'adj.',
    viMeaning: 'phổ biến, thịnh hành',
    plainEnglish: 'Common and widespread in a particular area or time.',
    synonyms: 'common, widespread, frequent, usual',
  },
  empirical: {
    posAbbr: 'adj.',
    viMeaning: 'dựa trên thực nghiệm và quan sát',
    plainEnglish: 'Based on observation and real data rather than theory.',
    synonyms: 'observed, practical, factual, data-based',
  },
  feasible: {
    posAbbr: 'adj.',
    viMeaning: 'khả thi, có thể thực hiện được',
    plainEnglish: 'Possible and practical to do easily.',
    synonyms: 'possible, doable, practical, workable',
  },
  stringent: {
    posAbbr: 'adj.',
    viMeaning: 'nghiêm ngặt, chặt chẽ',
    plainEnglish: 'Very strict, precise, and demanding.',
    synonyms: 'strict, firm, tough, rigid',
  },
  tentative: {
    posAbbr: 'adj.',
    viMeaning: 'tạm thời, chưa chắc chắn',
    plainEnglish: 'Not yet final or fully decided.',
    synonyms: 'uncertain, temporary, cautious, unconfirmed',
  },
};

const VISUAL_METAPHOR_MAP: Record<string, string> = {
  ephemeral: 'hourglass sand',
  transient: 'hourglass sand',
  fleeting: 'shooting star night sky',
  mitigate: 'calm ocean harbor',
  alleviate: 'calm ocean harbor',
  admonition: 'lighthouse storm',
  cautionary: 'lighthouse storm',
  interplay: 'clockwork gears',
  reciprocal: 'clockwork gears',
  ambiguous: 'stone labyrinth',
  equivocal: 'stone labyrinth',
  bolster: 'stone arch bridge',
  reinforce: 'stone arch bridge',
  corroborate: 'magnifying glass evidence',
  substantiate: 'magnifying glass evidence',
  pragmatic: 'brass compass',
  tenacious: 'mountain climber peak',
  resilient: 'bamboo forest',
  ameliorate: 'botanical garden bloom',
  ubiquitous: 'starry night sky',
  catalyst: 'chemistry glass flask',
  disparate: 'colorful mosaic tile',
  synthesis: 'glass prism rainbow',
  isolating: 'electrical circuit board',
  isolate: 'electrical circuit board',
  regulate: 'balance scale',
  innovative: 'futuristic architecture',
  sufficient: 'water reservoir dam',
  counteract: 'protective shield',
  fusion: 'architectural glass dome',
  soothed: 'tranquil mountain lake',
  soothe: 'tranquil mountain lake',
  triggered: 'domino chain reaction',
  trigger: 'domino chain reaction',
  throughput: 'shipping container port',
  adapting: 'chameleon nature',
  adapt: 'chameleon nature',
  incorporating: 'puzzle pieces interlock',
  fabricating: 'industrial steel forge',
  elude: 'misty forest path',
  tolerate: 'desert cactus',
  predictable: 'metronome pendulum',
  idealistic: 'sunrise horizon',
  timeworn: 'ancient stone ruins',
  superficial: 'water ripple surface',
  unsettled: 'stormy ocean waves',
  uncommon: 'rare blue butterfly',
  complementing: 'yin yang balance',
  aesthetic: 'art gallery sculpture',
  obscure: 'night fog streetlight',
  lucid: 'clear crystal water',
  proliferate: 'coral reef ecosystem',
  disseminate: 'radio antenna tower',
  venerate: 'classical marble temple',
  exonerate: 'courthouse scales justice',
  obfuscate: 'thick mountain fog',
};

const POS_TO_ABBR: Record<string, string> = {
  noun: 'n.',
  verb: 'v.',
  adjective: 'adj.',
  adverb: 'adv.',
  preposition: 'prep.',
  conjunction: 'conj.',
  pronoun: 'pron.',
  interjection: 'interj.',
};

function isBadWikiImageUrl(url: string): boolean {
  if (/\.svg(\?|$)/i.test(url)) return true;
  const filename = url.split('?')[0]?.split('/').pop() ?? url;
  return /disambig|wiki[-_]?logo|wiktionary|flag_of|symbol|question_book|commons-logo|edit-clear|padlock|ambox|oojs|loudspeaker/i.test(
    filename
  );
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

function getWordCandidates(cleanWord: string): string[] {
  const w = cleanWord.toLowerCase().replace(/^['"“”‘’.,;:!?()[\]]+|['"“”‘’.,;:!?()[\]]+$/g, '');
  if (!w) return [];
  const candidates = [w];
  if (w.endsWith("'s") || w.endsWith('’s')) {
    candidates.push(w.slice(0, -2));
  }
  if (w.endsWith('ies') && w.length > 4) {
    candidates.push(`${w.slice(0, -3)}y`);
  } else if (w.endsWith('es') && w.length > 4) {
    candidates.push(w.slice(0, -2));
  } else if (w.endsWith('s') && w.length > 3) {
    candidates.push(w.slice(0, -1));
  }
  if (w.endsWith('ied') && w.length > 4) {
    candidates.push(`${w.slice(0, -3)}y`);
  } else if (w.endsWith('ed') && w.length > 4) {
    candidates.push(w.slice(0, -2), w.slice(0, -1));
  }
  if (w.endsWith('ing') && w.length > 5) {
    const stem = w.slice(0, -3);
    candidates.push(stem, `${stem}e`);
  }
  return [...new Set(candidates.filter(Boolean))];
}

export function resolveVisualQuery(word: string, preferredQuery?: string): string {
  const preferred = preferredQuery?.trim();
  if (preferred && preferred.length >= 2) {
    return preferred;
  }
  const candidates = getWordCandidates(word);
  for (const c of candidates) {
    if (VISUAL_METAPHOR_MAP[c]) {
      return VISUAL_METAPHOR_MAP[c];
    }
  }
  return candidates[0] ?? word.trim();
}

function findHelperEntry(word: string): AcademicHelperEntry | undefined {
  const exact = word.trim().toLowerCase();
  if (!exact) return undefined;
  if (ACADEMIC_HELPER_MAP[exact]) return ACADEMIC_HELPER_MAP[exact];
  for (const candidate of getWordCandidates(word)) {
    if (ACADEMIC_HELPER_MAP[candidate]) {
      return ACADEMIC_HELPER_MAP[candidate];
    }
  }
  return undefined;
}

interface FreeDictionaryParsed {
  posAbbr: string;
  definition: string;
  synonyms: string[];
  example: string;
}

async function fetchFreeDictionary(word: string): Promise<FreeDictionaryParsed | null> {
  const trimmed = word.trim();
  if (!trimmed || /\s+/.test(trimmed)) {
    return null;
  }

  const lookupTerm = getWordCandidates(trimmed)[0] ?? trimmed;

  for (const term of [...new Set([trimmed.toLowerCase(), lookupTerm])]) {
    if (!term) continue;
    try {
      const res = await fetchWithTimeout(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(term)}`,
        { method: 'GET' },
        DICT_TIMEOUT_MS
      );
      if (!res.ok) continue;

      const json = (await res.json()) as Array<{
        meanings?: Array<{
          partOfSpeech?: string;
          synonyms?: string[];
          definitions?: Array<{
            definition?: string;
            example?: string;
            synonyms?: string[];
          }>;
        }>;
      }>;

      const entry = Array.isArray(json) ? json[0] : undefined;
      const firstMeaning = entry?.meanings?.[0];
      const definitions = firstMeaning?.definitions ?? [];
      const firstDef = definitions.find((d) => typeof d.definition === 'string' && d.definition.trim());
      if (!firstDef?.definition) continue;

      // Pick the clearest/shortest reasonable definition among the top 3 for plain English readability
      const shortCandidate = definitions
        .slice(0, 3)
        .map((d) => d.definition?.trim() ?? '')
        .filter((d) => d.length >= 8)
        .sort((a, b) => a.length - b.length)[0];
      const chosenDef = shortCandidate || firstDef.definition.trim();

      const rawPos = (firstMeaning?.partOfSpeech ?? '').toLowerCase();
      const posAbbr = POS_TO_ABBR[rawPos] ?? (rawPos ? `${rawPos}.` : '');

      const synonymSet = new Set<string>();
      for (const s of [...(firstMeaning?.synonyms ?? []), ...(firstDef.synonyms ?? [])]) {
        const cleanSyn = typeof s === 'string' ? s.trim() : '';
        if (cleanSyn && cleanSyn.toLowerCase() !== term) {
          synonymSet.add(cleanSyn);
          if (synonymSet.size >= 4) break;
        }
      }

      let example = firstDef.example?.trim() ?? '';
      if (!example && entry?.meanings) {
        for (const m of entry.meanings) {
          const hit = m.definitions?.find((d) => typeof d.example === 'string' && d.example.trim());
          if (hit?.example) {
            example = hit.example.trim();
            break;
          }
        }
      }

      return {
        posAbbr,
        definition: chosenDef,
        synonyms: [...synonymSet],
        example,
      };
    } catch {
      // Ignore network/timeout error and fall back gracefully
    }
  }
  return null;
}

interface DatamuseWordItem {
  word?: string;
  score?: number;
  tags?: string[];
  defs?: string[];
}

function parseDatamuseFrequency(tags?: string[]): number {
  if (!Array.isArray(tags)) return 0;
  for (const tag of tags) {
    if (typeof tag === 'string' && tag.startsWith('f:')) {
      const val = Number(tag.slice(2));
      if (Number.isFinite(val)) return val;
    }
  }
  return 0;
}

function parseDatamuseDef(defs?: string[]): { posAbbr: string; definition: string } {
  if (!Array.isArray(defs) || defs.length === 0) {
    return { posAbbr: '', definition: '' };
  }
  const first = defs.find((d) => typeof d === 'string' && d.trim());
  if (!first) return { posAbbr: '', definition: '' };
  const tabIdx = first.indexOf('\t');
  if (tabIdx === -1) {
    return { posAbbr: '', definition: first.trim() };
  }
  const rawPos = first.slice(0, tabIdx).trim().toLowerCase();
  const posMap: Record<string, string> = {
    n: 'n.',
    v: 'v.',
    adj: 'adj.',
    adv: 'adv.',
  };
  const defText = first.slice(tabIdx + 1).trim();
  const formattedDef =
    defText.length > 0 ? defText.charAt(0).toUpperCase() + defText.slice(1) : '';
  return {
    posAbbr: posMap[rawPos] ?? POS_TO_ABBR[rawPos] ?? '',
    definition: formattedDef,
  };
}

async function fetchDatamuseSynonyms(word: string): Promise<string[]> {
  const trimmed = word.trim();
  if (!trimmed || /\s+/.test(trimmed)) return [];
  const candidates = new Set(getWordCandidates(trimmed));
  const lookup = getWordCandidates(trimmed)[0] ?? trimmed.toLowerCase();

  try {
    const res = await fetchWithTimeout(
      `https://api.datamuse.com/words?rel_syn=${encodeURIComponent(lookup)}&md=f&max=8`,
      { method: 'GET' },
      DICT_TIMEOUT_MS
    );
    if (!res.ok) return [];
    const items = (await res.json()) as DatamuseWordItem[];
    if (!Array.isArray(items)) return [];

    return items
      .filter((item) => {
        const w = item.word?.trim().toLowerCase() ?? '';
        return w.length > 1 && !candidates.has(w) && w !== trimmed.toLowerCase();
      })
      .sort((a, b) => parseDatamuseFrequency(b.tags) - parseDatamuseFrequency(a.tags))
      .map((item) => item.word!.trim())
      .filter((w, idx, arr) => arr.findIndex((x) => x.toLowerCase() === w.toLowerCase()) === idx)
      .slice(0, 4);
  } catch {
    return [];
  }
}

async function fetchDatamuseMlFallback(
  word: string
): Promise<{ synonyms: string[]; definition: string; posAbbr: string }> {
  const trimmed = word.trim();
  if (!trimmed || /\s+/.test(trimmed)) {
    return { synonyms: [], definition: '', posAbbr: '' };
  }
  const candidates = new Set(getWordCandidates(trimmed));
  const lookup = getWordCandidates(trimmed)[0] ?? trimmed.toLowerCase();

  try {
    const res = await fetchWithTimeout(
      `https://api.datamuse.com/words?ml=${encodeURIComponent(lookup)}&md=fd&max=8`,
      { method: 'GET' },
      DICT_TIMEOUT_MS
    );
    if (!res.ok) return { synonyms: [], definition: '', posAbbr: '' };
    const items = (await res.json()) as DatamuseWordItem[];
    if (!Array.isArray(items) || items.length === 0) {
      return { synonyms: [], definition: '', posAbbr: '' };
    }

    let definition = '';
    let posAbbr = '';
    for (const item of items) {
      const parsedDef = parseDatamuseDef(item.defs);
      if (parsedDef.definition) {
        definition = parsedDef.definition;
        posAbbr = parsedDef.posAbbr;
        break;
      }
    }

    const synonyms = items
      .filter((item) => {
        const w = item.word?.trim().toLowerCase() ?? '';
        return w.length > 1 && !w.includes(' ') && !candidates.has(w) && w !== trimmed.toLowerCase();
      })
      .sort((a, b) => parseDatamuseFrequency(b.tags) - parseDatamuseFrequency(a.tags))
      .map((item) => item.word!.trim())
      .slice(0, 4);

    return { synonyms, definition, posAbbr };
  } catch {
    return { synonyms: [], definition: '', posAbbr: '' };
  }
}

async function fetchVietnameseTranslation(word: string): Promise<string> {
  const query = word.trim();
  if (!query) return '';
  try {
    const res = await fetchWithTimeout(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(query)}&langpair=en|vi`,
      { method: 'GET' },
      DICT_TIMEOUT_MS
    );
    if (!res.ok) return '';
    const json = (await res.json()) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    };
    const translated = json?.responseData?.translatedText?.trim() ?? '';
    if (
      !translated ||
      /MYMEMORY WARNING|QUERY LENGTH|PLEASE SELECT|INVALID/i.test(translated)
    ) {
      return '';
    }
    return translated;
  } catch {
    return '';
  }
}

export async function generateKeylessFlashcardText(
  word: string,
  sourceContext?: string
): Promise<KeylessTextResult> {
  const cleanWord = word.trim();
  const trimmedContext = sourceContext?.trim();
  const isPhrase = /\s+/.test(cleanWord);
  const helper = findHelperEntry(cleanWord);

  const [dictResult, synResult, viResult] = await Promise.allSettled([
    isPhrase ? Promise.resolve(null) : fetchFreeDictionary(cleanWord),
    isPhrase ? Promise.resolve([] as string[]) : fetchDatamuseSynonyms(cleanWord),
    fetchVietnameseTranslation(cleanWord),
  ]);

  const dict = dictResult.status === 'fulfilled' ? dictResult.value : null;
  const relSyns = synResult.status === 'fulfilled' ? synResult.value : [];
  const viRaw = viResult.status === 'fulfilled' ? viResult.value : '';
  const viOnline = viRaw && viRaw.toLowerCase() !== cleanWord.toLowerCase() ? viRaw : '';

  const mergedSynonyms: string[] = [];
  const seenSyns = new Set<string>([cleanWord.toLowerCase()]);
  for (const candidate of [...relSyns, ...(dict?.synonyms ?? [])]) {
    const c = candidate.trim();
    const lower = c.toLowerCase();
    if (!c || seenSyns.has(lower)) continue;
    seenSyns.add(lower);
    mergedSynonyms.push(c);
    if (mergedSynonyms.length >= 4) break;
  }

  let mlDef = '';
  let mlPosAbbr = '';
  if (!isPhrase && (mergedSynonyms.length < 2 || !dict?.definition)) {
    const ml = await fetchDatamuseMlFallback(cleanWord);
    mlDef = ml.definition;
    mlPosAbbr = ml.posAbbr;
    if (mergedSynonyms.length < 2) {
      for (const candidate of ml.synonyms) {
        const c = candidate.trim();
        const lower = c.toLowerCase();
        if (!c || seenSyns.has(lower)) continue;
        seenSyns.add(lower);
        mergedSynonyms.push(c);
        if (mergedSynonyms.length >= 4) break;
      }
    }
  }

  const posAbbr = dict?.posAbbr || mlPosAbbr || helper?.posAbbr || '';
  const posPrefix = posAbbr ? `(${posAbbr}) ` : '';
  const viMeaning = viOnline || helper?.viMeaning || '';

  const plainEnglish =
    dict?.definition ||
    mlDef ||
    helper?.plainEnglish ||
    (trimmedContext
      ? `Used in context: "${trimmedContext.slice(0, 140)}"`
      : isPhrase
      ? 'English phrase saved for active study.'
      : 'Vocabulary term saved for active study.');

  const backMeaning = viMeaning ? `${posPrefix}${viMeaning}` : `${posPrefix}${plainEnglish}`;

  const synonyms =
    mergedSynonyms.length > 0
      ? mergedSynonyms.join(', ')
      : helper?.synonyms ?? '';

  const hasSentenceContext =
    trimmedContext &&
    trimmedContext.toLowerCase() !== cleanWord.toLowerCase() &&
    trimmedContext.split(/\s+/).length >= 4
      ? trimmedContext
      : '';
  const example = hasSentenceContext || dict?.example || helper?.example || '';

  const hasLiveData = Boolean(dict || viOnline || mlDef || relSyns.length > 0);
  return {
    backMeaning,
    plainEnglish,
    synonyms,
    example,
    visualQuery: resolveVisualQuery(cleanWord),
    source: hasLiveData ? 'dictionary' : helper ? 'helper' : 'context',
  };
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

async function compressImageBlob(rawBlob: Blob): Promise<{ blob: Blob; mimeType: string }> {
  const fallbackMime =
    rawBlob.type && rawBlob.type.startsWith('image/') ? rawBlob.type : 'image/jpeg';

  if (
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return { blob: rawBlob, mimeType: fallbackMime };
  }

  const objectUrl = URL.createObjectURL(rawBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = globalThis.setTimeout(() => {
        reject(new Error('Image decode timeout'));
      }, 8_000);
      el.onload = () => {
        globalThis.clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        globalThis.clearTimeout(timer);
        reject(new Error('Image decode failed'));
      };
      el.src = objectUrl;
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
      return { blob: rawBlob, mimeType: fallbackMime };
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

    return { blob: rawBlob, mimeType: fallbackMime };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function fetchWikimediaThumbnail(query: string): Promise<{ blob: Blob; mimeType: string } | null> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return null;

  try {
    const apiUrl =
      'https://en.wikipedia.org/w/api.php' +
      `?action=query&generator=search&gsrsearch=${encodeURIComponent(cleanQuery)}` +
      '&gsrlimit=4&prop=pageimages&piprop=thumbnail&pithumbsize=512&format=json&origin=*';

    const searchRes = await fetchWithTimeout(apiUrl, { method: 'GET' }, WIKI_SEARCH_TIMEOUT_MS);
    if (!searchRes.ok) return null;

    const json = (await searchRes.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            index?: number;
            title?: string;
            thumbnail?: { source?: string };
          }
        >;
      };
    };

    const pages = Object.values(json?.query?.pages ?? {}).sort(
      (a, b) => (a.index ?? 99) - (b.index ?? 99)
    );

    for (const page of pages) {
      const thumbUrl = page.thumbnail?.source;
      if (!thumbUrl || isBadWikiImageUrl(thumbUrl)) continue;

      try {
        const imgRes = await fetchWithTimeout(
          thumbUrl,
          { method: 'GET', mode: 'cors' },
          WIKI_IMAGE_TIMEOUT_MS
        );
        if (!imgRes.ok) continue;

        const ct = imgRes.headers.get('content-type') ?? '';
        if (ct && !ct.toLowerCase().startsWith('image/')) continue;

        const rawBlob = await imgRes.blob();
        if (!rawBlob || rawBlob.size === 0) continue;

        return await compressImageBlob(rawBlob);
      } catch {
        // Try next candidate thumbnail
      }
    }
  } catch {
    // Fallback to procedural illustration
  }

  return null;
}

async function fetchWikimediaCommonsImage(
  query: string
): Promise<{ blob: Blob; mimeType: string } | null> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return null;

  try {
    const apiUrl =
      'https://commons.wikimedia.org/w/api.php' +
      `?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
        `${cleanQuery} filetype:bitmap`
      )}` +
      '&gsrlimit=5&prop=imageinfo&iiprop=url|mime&iiurlwidth=512&format=json&origin=*';

    const searchRes = await fetchWithTimeout(apiUrl, { method: 'GET' }, WIKI_SEARCH_TIMEOUT_MS);
    if (!searchRes.ok) return null;

    const json = (await searchRes.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            index?: number;
            imageinfo?: Array<{ thumburl?: string; url?: string; mime?: string }>;
          }
        >;
      };
    };

    const pages = Object.values(json?.query?.pages ?? {}).sort(
      (a, b) => (a.index ?? 99) - (b.index ?? 99)
    );

    for (const page of pages) {
      const info = page.imageinfo?.[0];
      const imgUrl = info?.thumburl || info?.url;
      if (!imgUrl || isBadWikiImageUrl(imgUrl)) continue;
      if (info?.mime && !info.mime.toLowerCase().startsWith('image/')) continue;

      try {
        const imgRes = await fetchWithTimeout(
          imgUrl,
          { method: 'GET', mode: 'cors' },
          WIKI_IMAGE_TIMEOUT_MS
        );
        if (!imgRes.ok) continue;
        const ct = imgRes.headers.get('content-type') ?? '';
        if (ct && !ct.toLowerCase().startsWith('image/')) continue;
        const rawBlob = await imgRes.blob();
        if (!rawBlob || rawBlob.size === 0) continue;
        return await compressImageBlob(rawBlob);
      } catch {
        // Try next Commons image candidate
      }
    }
  } catch {
    // No Commons match
  }

  return null;
}

const VISUAL_STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'to',
  'of',
  'in',
  'on',
  'at',
  'for',
  'with',
  'by',
  'from',
  'as',
  'or',
  'and',
  'but',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'something',
  'someone',
  'very',
  'much',
  'many',
  'more',
  'most',
  'only',
  'often',
  'usually',
  'relating',
  'having',
  'making',
  'state',
  'act',
  'process',
  'quality',
  'condition',
  'manner',
  'way',
]);

function extractConcreteVisualKeywords(plainEnglish?: string): string {
  if (!plainEnglish) return '';
  const words = plainEnglish
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !VISUAL_STOPWORDS.has(w));
  return [...new Set(words)].slice(0, 3).join(' ');
}

export async function generateKeylessIllustration(
  word: string,
  _backMeaning: string,
  preferredVisualQuery?: string,
  plainEnglish?: string
): Promise<KeylessImageResult> {
  const seen = new Set<string>();
  const queriesToTry: string[] = [];
  const pushQuery = (q?: string) => {
    const clean = q?.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    queriesToTry.push(clean);
  };

  pushQuery(resolveVisualQuery(word, preferredVisualQuery));
  pushQuery(extractConcreteVisualKeywords(plainEnglish));
  pushQuery(word);

  for (const query of queriesToTry) {
    const hit = await fetchWikimediaThumbnail(query);
    if (hit && hit.blob.size > 0) {
      return {
        imageBlob: hit.blob,
        imageMimeType: hit.mimeType,
        imageSource: 'wikimedia',
      };
    }
  }

  for (const query of queriesToTry.slice(0, 2)) {
    const commonsHit = await fetchWikimediaCommonsImage(query);
    if (commonsHit && commonsHit.blob.size > 0) {
      return {
        imageBlob: commonsHit.blob,
        imageMimeType: commonsHit.mimeType,
        imageSource: 'wikimedia',
      };
    }
  }

  return {
    imageError: 'No matching photo found on Wikimedia.',
  };
}
