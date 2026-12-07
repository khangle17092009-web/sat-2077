import type {
  DailyContract,
  MemoryShard,
  NetrunnerProfile,
  StudySet,
  StudyTerm,
} from '../types/sat';

export const DEFAULT_STUDY_SET_ID = 'set-saved-from-practice';
export const DEFAULT_STUDY_SET_TITLE = 'Saved From Practice';
export const DEFAULT_STUDY_SET_DESCRIPTION =
  'Vocabulary and concepts captured while practicing.';

export type BulkImportFormat = 'AUTO' | 'HYPHEN' | 'TAB' | 'COMMA';

export interface ParsedBulkTerm {
  term: string;
  definition: string;
  plainEnglish?: string;
  example?: string;
  synonyms?: string;
  needsEnrichment: boolean;
}

export interface SpeechSpeakResult {
  ok: boolean;
  reason?: string;
}

export function createEntityId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createDefaultStudySet(nowIso = new Date().toISOString()): StudySet {
  return {
    id: DEFAULT_STUDY_SET_ID,
    title: DEFAULT_STUDY_SET_TITLE,
    description: DEFAULT_STUDY_SET_DESCRIPTION,
    isDefault: true,
    terms: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function asNonEmptyString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asOptionalString(value: unknown): string | undefined {
  const s = asNonEmptyString(value);
  return s.length > 0 ? s : undefined;
}

export function sanitizeStudyTerm(
  raw: unknown,
  fallbackIso = new Date().toISOString()
): StudyTerm | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const term = asNonEmptyString(obj.term ?? obj.front);
  if (!term) return null;

  const definitionRaw = asNonEmptyString(obj.definition ?? obj.backMeaning);
  const plainEnglish = asOptionalString(obj.plainEnglish);
  const definition = definitionRaw || plainEnglish || '';

  const id = asNonEmptyString(obj.id) || createEntityId('term');
  const createdAt = asNonEmptyString(obj.createdAt) || fallbackIso;
  const updatedAt = asOptionalString(obj.updatedAt);
  const isMathFormula =
    typeof obj.isMathFormula === 'boolean'
      ? obj.isMathFormula
      : obj.tier === 'MATH_FORMULA'
      ? true
      : undefined;

  return {
    id,
    term,
    definition,
    plainEnglish,
    synonyms: asOptionalString(obj.synonyms),
    example: asOptionalString(obj.example),
    imageId: asOptionalString(obj.imageId),
    imageUrl: asOptionalString(obj.imageUrl),
    sourceContext: asOptionalString(obj.sourceContext),
    starred: Boolean(obj.starred),
    aiGenerated: typeof obj.aiGenerated === 'boolean' ? obj.aiGenerated : undefined,
    isMathFormula,
    createdAt,
    updatedAt,
  };
}

export function convertMemoryShardToStudyTerm(
  raw: MemoryShard | Record<string, unknown>,
  fallbackIso = new Date().toISOString()
): StudyTerm | null {
  return sanitizeStudyTerm(raw, fallbackIso);
}

function sanitizeStudySet(raw: unknown, fallbackIso = new Date().toISOString()): StudySet | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawId = asNonEmptyString(obj.id);
  const isDefault = rawId === DEFAULT_STUDY_SET_ID || Boolean(obj.isDefault);
  const id = isDefault && !rawId ? DEFAULT_STUDY_SET_ID : rawId || createEntityId('set');
  const title =
    id === DEFAULT_STUDY_SET_ID
      ? DEFAULT_STUDY_SET_TITLE
      : asNonEmptyString(obj.title) || 'Untitled Study Set';

  const rawTerms = Array.isArray(obj.terms) ? obj.terms : [];
  const seenIds = new Set<string>();
  const terms: StudyTerm[] = [];
  for (const item of rawTerms) {
    const clean = sanitizeStudyTerm(item, fallbackIso);
    if (!clean || seenIds.has(clean.id)) continue;
    seenIds.add(clean.id);
    terms.push(clean);
  }

  return {
    id,
    title,
    description: asOptionalString(obj.description),
    isDefault: id === DEFAULT_STUDY_SET_ID ? true : Boolean(obj.isDefault),
    terms,
    createdAt: asNonEmptyString(obj.createdAt) || fallbackIso,
    updatedAt: asNonEmptyString(obj.updatedAt) || fallbackIso,
  };
}

export function normalizeDailyContracts(contracts?: DailyContract[]): DailyContract[] {
  if (!Array.isArray(contracts)) return [];
  return contracts.map((contract) => {
    if (contract && contract.id === 'contract-shards') {
      return {
        ...contract,
        title: 'STUDY SET SYNC // 15 RECALLS',
        description: 'Practice 15 Study Set terms in Learn, Match, Write, or Test',
      };
    }
    return contract;
  });
}

export function migratePersistedStudySets(input: {
  studySets?: unknown;
  customShards?: unknown;
  activeStudySetId?: unknown;
}): {
  studySets: StudySet[];
  activeStudySetId: string;
  customShards: MemoryShard[];
} {
  const nowIso = new Date().toISOString();
  const sets: StudySet[] = [];
  const seenSetIds = new Set<string>();

  if (Array.isArray(input.studySets)) {
    for (const rawSet of input.studySets) {
      const cleanSet = sanitizeStudySet(rawSet, nowIso);
      if (!cleanSet || seenSetIds.has(cleanSet.id)) continue;
      seenSetIds.add(cleanSet.id);
      sets.push(cleanSet);
    }
  }

  let defaultSet =
    sets.find((s) => s.id === DEFAULT_STUDY_SET_ID) ??
    sets.find((s) => s.isDefault);
  if (!defaultSet) {
    defaultSet = createDefaultStudySet(nowIso);
    sets.unshift(defaultSet);
  } else {
    for (const s of sets) {
      s.isDefault = s === defaultSet;
    }
    if (defaultSet.id === DEFAULT_STUDY_SET_ID) {
      defaultSet.title = DEFAULT_STUDY_SET_TITLE;
    }
  }

  if (Array.isArray(input.customShards) && input.customShards.length > 0) {
    const existingTermIds = new Set(defaultSet.terms.map((t) => t.id));
    const migratedTerms: StudyTerm[] = [];

    for (const rawShard of input.customShards) {
      if (!rawShard || typeof rawShard !== 'object') continue;
      const converted = convertMemoryShardToStudyTerm(
        rawShard as MemoryShard | Record<string, unknown>,
        nowIso
      );
      if (!converted || existingTermIds.has(converted.id)) continue;
      existingTermIds.add(converted.id);
      migratedTerms.push(converted);
    }

    if (migratedTerms.length > 0) {
      defaultSet.terms = [...migratedTerms, ...defaultSet.terms];
      defaultSet.updatedAt = nowIso;
    }
  }

  const candidateActiveId = asNonEmptyString(input.activeStudySetId);
  const activeStudySetId = sets.some((s) => s.id === candidateActiveId)
    ? candidateActiveId
    : defaultSet.id;

  return {
    studySets: sets,
    activeStudySetId,
    customShards: [],
  };
}

export function normalizeRestoredState<
  T extends {
    profile: NetrunnerProfile;
    studySets: StudySet[];
    activeStudySetId: string;
    customShards?: MemoryShard[];
  },
>(base: T, incoming: Partial<T>, mergedProfile: NetrunnerProfile): T {
  const migrated = migratePersistedStudySets({
    studySets: Array.isArray(incoming.studySets) ? incoming.studySets : undefined,
    customShards: Array.isArray(incoming.customShards) ? incoming.customShards : undefined,
    activeStudySetId: incoming.activeStudySetId,
  });

  return {
    ...base,
    ...incoming,
    profile: {
      ...mergedProfile,
      dailyContracts: normalizeDailyContracts(mergedProfile.dailyContracts),
    },
    studySets: migrated.studySets,
    activeStudySetId: migrated.activeStudySetId,
    customShards: [],
  };
}

export function parseCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function isBulkHeaderRow(cols: string[]): boolean {
  if (cols.length < 2) return false;
  const c0 = cols[0].trim().toLowerCase();
  const c1 = cols[1].trim().toLowerCase();
  return (
    (c0 === 'term' || c0 === 'front' || c0 === 'word') &&
    (c1 === 'definition' || c1 === 'backmeaning' || c1 === 'meaning')
  );
}

function splitFirstSpacedHyphen(line: string): [string, string] | null {
  const match = line.match(/^(.*?)\s+[-–—]\s*(.*)$/);
  if (!match) return null;
  const left = match[1].trim();
  const right = match[2].trim();
  if (!left) return null;
  return [left, right];
}

function splitFirstAnyHyphen(line: string): [string, string] | null {
  const spaced = splitFirstSpacedHyphen(line);
  if (spaced) return spaced;
  const idx = line.indexOf('-');
  if (idx <= 0) return null;
  const left = line.slice(0, idx).trim();
  const right = line.slice(idx + 1).trim();
  if (!left) return null;
  return [left, right];
}

export function parseBulkStudyTerms(
  rawText: string,
  format: BulkImportFormat = 'AUTO'
): ParsedBulkTerm[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const parsed: ParsedBulkTerm[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (format === 'TAB' || (format === 'AUTO' && line.includes('\t'))) {
      const cols = line.split('\t').map((c) => c.trim());
      if (i === 0 && isBulkHeaderRow(cols)) continue;
      const term = cols[0] ?? '';
      if (!term) continue;
      const definition = cols[1] ?? '';
      const example = cols[2] || undefined;
      const synonyms = cols[3] || undefined;
      const plainEnglish = cols[4] || undefined;
      parsed.push({
        term,
        definition,
        plainEnglish,
        example,
        synonyms,
        needsEnrichment: definition.length === 0,
      });
      continue;
    }

    if (format === 'HYPHEN') {
      const split = splitFirstAnyHyphen(line);
      if (split) {
        const [term, definition] = split;
        parsed.push({
          term,
          definition,
          needsEnrichment: definition.length === 0,
        });
      } else {
        parsed.push({
          term: line,
          definition: '',
          needsEnrichment: true,
        });
      }
      continue;
    }

    if (format === 'AUTO') {
      const spacedHyphen = splitFirstSpacedHyphen(line);
      if (spacedHyphen) {
        const [term, definition] = spacedHyphen;
        parsed.push({
          term,
          definition,
          needsEnrichment: definition.length === 0,
        });
        continue;
      }

      if (line.includes(',')) {
        const cols = parseCsvRow(line);
        if (i === 0 && isBulkHeaderRow(cols)) continue;
        const term = cols[0] ?? '';
        if (!term) continue;
        const definition = cols[1] ?? '';
        const example = cols[2] || undefined;
        const synonyms = cols[3] || undefined;
        parsed.push({
          term,
          definition,
          example,
          synonyms,
          needsEnrichment: definition.length === 0,
        });
        continue;
      }

      // Word-only (including hyphenated single words like "high-stakes" or phrases)
      parsed.push({
        term: line,
        definition: '',
        needsEnrichment: true,
      });
      continue;
    }

    // COMMA mode
    const cols = parseCsvRow(line);
    if (i === 0 && isBulkHeaderRow(cols)) continue;
    const term = cols[0] ?? '';
    if (!term) continue;
    const definition = cols[1] ?? '';
    const example = cols[2] || undefined;
    const synonyms = cols[3] || undefined;
    parsed.push({
      term,
      definition,
      example,
      synonyms,
      needsEnrichment: definition.length === 0,
    });
  }

  return parsed;
}

export function speakEnglishTerm(term: string): SpeechSpeakResult {
  const clean = term.trim();
  if (!clean) {
    return { ok: false, reason: 'Empty term' };
  }

  if (
    typeof window === 'undefined' ||
    typeof window.speechSynthesis === 'undefined' ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return { ok: false, reason: 'Speech synthesis is unavailable in this browser' };
  }

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = 'en-US';
    utterance.rate = 0.95;

    if (typeof synth.getVoices === 'function') {
      const voices = synth.getVoices();
      const preferred =
        voices.find((v) => v.lang.replace('_', '-').toLowerCase() === 'en-us') ??
        voices.find((v) => v.lang.replace('_', '-').toLowerCase().startsWith('en'));
      if (preferred) {
        utterance.voice = preferred;
      }
    }

    synth.speak(utterance);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Unable to play pronunciation audio',
    };
  }
}
