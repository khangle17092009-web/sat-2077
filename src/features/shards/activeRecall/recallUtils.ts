import type { MemoryShard, ShardSrsState, ShardTier } from '../../../types/sat';
import { isShardDue } from '../../../lib/srs';

export type RecallModeId = 'FLASHCARDS' | 'LEARN' | 'MATCH' | 'WRITE' | 'TEST';
export type DeckFilterTier = 'ALL' | ShardTier;
export type DeckScope = 'ALL' | 'DUE';
export type SessionSizeOption = '10' | '20' | 'DUE_FIRST';
export type TestQuestionType = 'MCQ' | 'TRUE_FALSE' | 'WRITE';

export interface McqOption {
  id: string;
  label: string;
}

export interface ClozeResult {
  masked: string;
  matchedText: string;
}

export interface WriteGradeResult {
  correct: boolean;
  status: 'EXACT' | 'NEAR_MATCH' | 'WRONG';
  distance: number;
  acceptedTarget: string;
}

export interface LearnPrompt {
  kind: 'CLOZE_MCQ' | 'DEFINITION_MCQ';
  promptTitle: string;
  promptSubtitle?: string;
  maskedExample?: string;
  options: McqOption[];
  correctOptionId: string;
}

export interface TestQuestionItem {
  id: string;
  shard: MemoryShard;
  type: TestQuestionType;
  promptTitle: string;
  promptSubtext?: string;
  options?: McqOption[];
  tfStatement?: string;
  correctValue: string;
  correctDisplay: string;
}

export interface RecallModeCommonProps {
  tier: DeckFilterTier;
  scope: DeckScope;
  sessionSize: SessionSizeOption;
  pool: MemoryShard[];
  tierShards: MemoryShard[];
  allShards: MemoryShard[];
  onExit: () => void;
  onSwitchScopeAll?: () => void;
  onOpenCreateCustom?: () => void;
  onSwitchTier?: (tier: DeckFilterTier) => void;
}

export const KATEX_SAFE_WRAPPER =
  'w-full min-w-0 overflow-x-auto [&_p]:m-0 [&_.katex-display]:my-1 [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_.katex-display]:text-[0.88em]';

export function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function shuffleArray<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function normalizeCompare(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeRecallAnswer(input: string, stripPunctuation = false): string {
  let out = input
    .trim()
    .toLowerCase()
    .replace(/[\u2018\u2019']/g, "'")
    .replace(/[-_]+/g, ' ');
  if (stripPunctuation) {
    out = out.replace(/&/g, ' and ').replace(/[^a-z0-9\s']/g, ' ');
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);

  for (let j = 0; j <= n; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) {
      prev[j] = curr[j];
    }
  }

  return prev[n];
}

/**
 * KaTeX-safe, regex-escaped, stem-aware cloze masker.
 * Skips `$...$` and `$$...$$` math spans so LaTeX is never corrupted.
 */
export function maskWordInExample(front: string, example?: string): ClozeResult | null {
  const target = front.trim();
  if (!target || !example || !example.trim()) return null;

  const segments = example.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g);
  const escapedTarget = escapeRegExp(target);
  const exactRegex = new RegExp(`(^|[^a-zA-Z0-9])(${escapedTarget})(?=$|[^a-zA-Z0-9])`, 'gi');

  let matchedText = '';
  let replaced = false;

  const exactSegments = segments.map((seg) => {
    if (!seg || seg.startsWith('$')) return seg;
    return seg.replace(exactRegex, (_full, prefix: string, word: string) => {
      replaced = true;
      if (!matchedText) matchedText = word;
      return `${prefix}_____`;
    });
  });

  if (replaced) {
    return { masked: exactSegments.join(''), matchedText };
  }

  // Stem fallback for inflected single-word vocab (e.g., illustrate -> illustrates, vary -> varied)
  if (!/\s/.test(target) && target.length >= 4) {
    const stem = target.length >= 5 ? target.slice(0, -1) : target.endsWith('y') || target.endsWith('e') ? target.slice(0, -1) : target;
    const minMatchLen = Math.max(4, target.length - 1);
    const escapedStem = escapeRegExp(stem);
    const stemRegex = new RegExp(`(^|[^a-zA-Z0-9])(${escapedStem}[a-zA-Z]*)(?=$|[^a-zA-Z0-9])`, 'gi');

    const stemSegments = segments.map((seg) => {
      if (!seg || seg.startsWith('$')) return seg;
      return seg.replace(stemRegex, (full, prefix: string, word: string) => {
        if (word.length < minMatchLen) return full;
        replaced = true;
        if (!matchedText) matchedText = word;
        return `${prefix}_____`;
      });
    });

    if (replaced) {
      return { masked: stemSegments.join(''), matchedText };
    }
  }

  return null;
}

export function prioritizeShards(
  pool: MemoryShard[],
  srsMap: Record<string, ShardSrsState>,
  limit?: number
): MemoryShard[] {
  const now = Date.now();
  const seen = new Set<string>();
  const due: MemoryShard[] = [];
  const later: MemoryShard[] = [];

  for (const shard of pool) {
    if (seen.has(shard.id)) continue;
    seen.add(shard.id);
    if (isShardDue(srsMap[shard.id], now)) {
      due.push(shard);
    } else {
      later.push(shard);
    }
  }

  due.sort((a, b) => {
    const sa = srsMap[a.id];
    const sb = srsMap[b.id];
    if (!sa && sb) return -1;
    if (sa && !sb) return 1;
    if (!sa && !sb) return 0;
    return new Date(sa.dueDate).getTime() - new Date(sb.dueDate).getTime();
  });

  later.sort((a, b) => {
    const sa = srsMap[a.id];
    const sb = srsMap[b.id];
    if (!sa || !sb) return 0;
    return new Date(sa.dueDate).getTime() - new Date(sb.dueDate).getTime();
  });

  const ordered = [...due, ...later];
  return typeof limit === 'number' ? ordered.slice(0, Math.max(0, limit)) : ordered;
}

export function selectSessionShards(
  pool: MemoryShard[],
  srsMap: Record<string, ShardSrsState>,
  sessionSize: SessionSizeOption
): MemoryShard[] {
  if (pool.length === 0) return [];
  const now = Date.now();

  if (sessionSize === 'DUE_FIRST') {
    const dueOnly = pool.filter((s) => isShardDue(srsMap[s.id], now));
    if (dueOnly.length > 0) {
      return shuffleArray(prioritizeShards(dueOnly, srsMap, 20));
    }
    return shuffleArray(prioritizeShards(pool, srsMap, 15));
  }

  const targetCount = sessionSize === '20' ? 20 : 10;
  return shuffleArray(prioritizeShards(pool, srsMap, targetCount));
}

function getFieldText(
  shard: MemoryShard,
  field: 'backMeaning' | 'front' | 'example'
): string {
  if (field === 'front') return shard.front;
  if (field === 'example') return shard.example?.trim() || shard.backMeaning;
  return shard.backMeaning;
}

export function getMatchRightText(shard: MemoryShard): string {
  if (shard.tier === 'MATH_FORMULA' && shard.example?.trim()) {
    return shard.example.trim();
  }
  return shard.backMeaning;
}

export function pickDistractors(
  target: MemoryShard,
  primaryPool: MemoryShard[],
  fallbackPool: MemoryShard[],
  count: number,
  field: 'backMeaning' | 'front' | 'example' = 'backMeaning'
): MemoryShard[] {
  const picked: MemoryShard[] = [];
  const seenIds = new Set<string>([target.id]);
  const seenValues = new Set<string>([normalizeCompare(getFieldText(target, field))]);

  const tryAddFrom = (candidates: MemoryShard[]) => {
    for (const candidate of shuffleArray(candidates)) {
      if (picked.length >= count) break;
      if (seenIds.has(candidate.id)) continue;
      const value = getFieldText(candidate, field);
      const norm = normalizeCompare(value);
      if (!norm || seenValues.has(norm)) continue;
      seenIds.add(candidate.id);
      seenValues.add(norm);
      picked.push(candidate);
    }
  };

  tryAddFrom(primaryPool);

  if (picked.length < count) {
    const isMath = target.tier === 'MATH_FORMULA';
    const sameCategoryFallback = fallbackPool.filter((s) =>
      isMath ? s.tier === 'MATH_FORMULA' : s.tier !== 'MATH_FORMULA'
    );
    tryAddFrom(sameCategoryFallback);
  }

  if (picked.length < count) {
    tryAddFrom(fallbackPool);
  }

  return picked;
}

export function buildLearnPrompt(
  shard: MemoryShard,
  primaryPool: MemoryShard[],
  fallbackPool: MemoryShard[],
  preferCloze: boolean
): LearnPrompt {
  const cloze =
    preferCloze && shard.tier !== 'MATH_FORMULA'
      ? maskWordInExample(shard.front, shard.example)
      : null;

  if (cloze) {
    const distractors = pickDistractors(shard, primaryPool, fallbackPool, 3, 'front');
    const options = shuffleArray([
      { id: shard.id, label: shard.front },
      ...distractors.map((d) => ({ id: d.id, label: d.front })),
    ]);

    return {
      kind: 'CLOZE_MCQ',
      promptTitle: 'Complete the context sentence with the matching shard',
      promptSubtitle: shard.backMeaning,
      maskedExample: cloze.masked,
      options,
      correctOptionId: shard.id,
    };
  }

  const useFormulaDisplay = shard.tier === 'MATH_FORMULA' && Boolean(shard.example?.trim());
  const optionField = useFormulaDisplay ? 'example' : 'backMeaning';
  const distractors = pickDistractors(shard, primaryPool, fallbackPool, 3, optionField);

  const options = shuffleArray([
    { id: shard.id, label: getFieldText(shard, optionField) },
    ...distractors.map((d) => ({ id: d.id, label: getFieldText(d, optionField) })),
  ]);

  return {
    kind: 'DEFINITION_MCQ',
    promptTitle: shard.front,
    promptSubtitle: useFormulaDisplay ? shard.backMeaning : undefined,
    options,
    correctOptionId: shard.id,
  };
}

export function buildMatchPairs(
  primaryPool: MemoryShard[],
  srsMap: Record<string, ShardSrsState>,
  maxPairs = 6
): MemoryShard[] {
  const now = Date.now();
  const dueBucket = shuffleArray(primaryPool.filter((s) => isShardDue(srsMap[s.id], now)));
  const laterBucket = shuffleArray(primaryPool.filter((s) => !isShardDue(srsMap[s.id], now)));
  const candidates = [...dueBucket, ...laterBucket];

  const selected: MemoryShard[] = [];
  const seenIds = new Set<string>();
  const seenFronts = new Set<string>();
  const seenRights = new Set<string>();

  for (const shard of candidates) {
    if (selected.length >= maxPairs) break;
    if (seenIds.has(shard.id)) continue;

    const normFront = normalizeCompare(shard.front);
    const normRight = normalizeCompare(getMatchRightText(shard));
    if (!normFront || !normRight) continue;
    if (seenFronts.has(normFront) || seenRights.has(normRight)) continue;

    seenIds.add(shard.id);
    seenFronts.add(normFront);
    seenRights.add(normRight);
    selected.push(shard);
  }

  return selected;
}

function getAcceptedTargets(shard: MemoryShard): string[] {
  const raw = shard.front.trim();
  if (!raw) return [];

  const targets = [raw];
  const noParens = raw.replace(/\([^)]*\)/g, '').trim();
  if (noParens && noParens !== raw) {
    targets.push(noParens);
  }

  if (shard.tier === 'MATH_FORMULA') {
    const insideParens = raw.match(/\(([^)]+)\)/g);
    if (insideParens) {
      for (const group of insideParens) {
        const inner = group.slice(1, -1).trim();
        if (inner.length >= 6 && !/^sat reference$/i.test(inner)) {
          targets.push(inner);
        }
      }
    }

    const parts = noParens.split(/\s*(?:&|—|\/)\s*/);
    for (const part of parts) {
      const cleaned = part.trim();
      if (cleaned.length >= 6) {
        targets.push(cleaned);
      }
    }
  }

  return Array.from(new Set(targets));
}

export function gradeWrittenAnswer(userInput: string, shard: MemoryShard): WriteGradeResult {
  const isMath = shard.tier === 'MATH_FORMULA';
  const normUser = normalizeRecallAnswer(userInput, isMath);

  if (!normUser) {
    return {
      correct: false,
      status: 'WRONG',
      distance: shard.front.length,
      acceptedTarget: shard.front,
    };
  }

  const candidates = getAcceptedTargets(shard);
  let bestDistance = Number.MAX_SAFE_INTEGER;

  for (const candidate of candidates) {
    const normCandidate = normalizeRecallAnswer(candidate, isMath);
    if (!normCandidate) continue;

    if (normUser === normCandidate) {
      return {
        correct: true,
        status: 'EXACT',
        distance: 0,
        acceptedTarget: shard.front,
      };
    }

    const dist = levenshteinDistance(normUser, normCandidate);
    if (dist < bestDistance) bestDistance = dist;

    if (normCandidate.length >= 4 && dist <= 1) {
      return {
        correct: true,
        status: 'NEAR_MATCH',
        distance: dist,
        acceptedTarget: shard.front,
      };
    }
  }

  return {
    correct: false,
    status: 'WRONG',
    distance: bestDistance,
    acceptedTarget: shard.front,
  };
}

export function buildWriteHint(shard: MemoryShard): {
  letterMask: string;
  synonyms?: string;
  maskedExample?: string;
} {
  const displayTarget =
    shard.tier === 'MATH_FORMULA'
      ? shard.front.replace(/\([^)]*\)/g, '').trim() || shard.front
      : shard.front.trim();

  const words = displayTarget.split(/\s+/);
  const maskedWords = words.map((word) => {
    const segments = word.split('-');
    return segments
      .map((seg) => {
        if (seg.length <= 1) return seg;
        return `${seg[0]} ${'_ '.repeat(seg.length - 1).trim()}`;
      })
      .join(' - ');
  });

  const charCount = displayTarget.replace(/\s+/g, '').length;
  const letterMask = `${maskedWords.join('   ')} (${charCount})`;

  const synonyms = shard.synonyms && shard.synonyms.trim().length > 0 ? shard.synonyms.trim() : undefined;
  const maskedExample =
    shard.tier !== 'MATH_FORMULA'
      ? maskWordInExample(shard.front, shard.example)?.masked
      : undefined;

  return { letterMask, synonyms, maskedExample };
}

export function buildTestQuestions(
  pool: MemoryShard[],
  fallbackPool: MemoryShard[],
  count: number,
  enabledTypes: TestQuestionType[]
): TestQuestionItem[] {
  if (pool.length === 0) return [];
  const safeTypes: TestQuestionType[] = enabledTypes.length > 0 ? enabledTypes : ['MCQ'];
  const selected = shuffleArray(pool).slice(0, Math.min(count, pool.length));

  const assignedTypes = shuffleArray(
    selected.map((_, idx) => safeTypes[idx % safeTypes.length])
  );

  return selected.map((shard, idx) => {
    const chosenType =
      shard.tier === 'MATH_FORMULA' && assignedTypes[idx] === 'WRITE'
        ? safeTypes.includes('MCQ')
          ? 'MCQ'
          : 'TRUE_FALSE'
        : assignedTypes[idx];

    const isMath = shard.tier === 'MATH_FORMULA' && Boolean(shard.example?.trim());

    if (chosenType === 'TRUE_FALSE') {
      const makeTrue = Math.random() >= 0.48;
      const field = isMath ? 'example' : 'backMeaning';
      const distractors = makeTrue
        ? []
        : pickDistractors(shard, pool, fallbackPool, 1, field);

      const actuallyTrue = makeTrue || distractors.length === 0;
      const statement = actuallyTrue
        ? getFieldText(shard, field)
        : getFieldText(distractors[0], field);

      return {
        id: `test-${idx}-${shard.id}`,
        shard,
        type: 'TRUE_FALSE',
        promptTitle: shard.front,
        promptSubtext: isMath && actuallyTrue ? shard.backMeaning : undefined,
        tfStatement: statement,
        options: [
          { id: 'TRUE', label: 'TRUE — Matches shard' },
          { id: 'FALSE', label: 'FALSE — Mismatch' },
        ],
        correctValue: actuallyTrue ? 'TRUE' : 'FALSE',
        correctDisplay: getFieldText(shard, field),
      };
    }

    if (chosenType === 'WRITE') {
      const cloze = maskWordInExample(shard.front, shard.example);
      return {
        id: `test-${idx}-${shard.id}`,
        shard,
        type: 'WRITE',
        promptTitle: shard.backMeaning,
        promptSubtext: cloze?.masked,
        correctValue: shard.front,
        correctDisplay: shard.front,
      };
    }

    // MCQ
    const field = isMath ? 'example' : 'backMeaning';
    const distractors = pickDistractors(shard, pool, fallbackPool, 3, field);
    const options = shuffleArray([
      { id: shard.id, label: getFieldText(shard, field) },
      ...distractors.map((d) => ({ id: d.id, label: getFieldText(d, field) })),
    ]);

    return {
      id: `test-${idx}-${shard.id}`,
      shard,
      type: 'MCQ',
      promptTitle: shard.front,
      promptSubtext: isMath ? shard.backMeaning : undefined,
      options,
      correctValue: shard.id,
      correctDisplay: getFieldText(shard, field),
    };
  });
}

export function deduplicateRecallResults(
  results: Array<{ shardId: string; correct: boolean }>
): Array<{ shardId: string; correct: boolean }> {
  const map = new Map<string, boolean>();
  for (const r of results) {
    if (!map.has(r.shardId)) {
      map.set(r.shardId, r.correct);
    }
  }
  return Array.from(map.entries()).map(([shardId, correct]) => ({ shardId, correct }));
}

export function formatMatchMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '--';
  return `${(ms / 1000).toFixed(1)}s`;
}
