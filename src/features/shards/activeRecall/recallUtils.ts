import type { ShardSrsState, StudySet, StudyTerm } from '../../../types/sat';
import { isShardDue } from '../../../lib/srs';

export type StudyModeId = 'LEARN' | 'MATCH' | 'WRITE' | 'TEST';
export type StudyScope = 'ALL' | 'STARRED';
export type SessionSizeOption = '10' | '20' | 'ALL';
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
  kind: 'CLOZE_MCQ' | 'DEFINITION_MCQ' | 'WRITE';
  promptTitle: string;
  promptSubtitle?: string;
  maskedExample?: string;
  formulaDisplay?: string;
  options: McqOption[];
  correctOptionId: string;
}

export interface TestQuestionItem {
  id: string;
  term: StudyTerm;
  type: TestQuestionType;
  promptTitle: string;
  promptSubtext?: string;
  options?: McqOption[];
  tfStatement?: string;
  correctValue: string;
  correctDisplay: string;
}

export interface StudyModeCommonProps {
  studySet: StudySet;
  scope: StudyScope;
  sessionSize: SessionSizeOption;
  pool: StudyTerm[];
  allSetTerms: StudyTerm[];
  onExit: () => void;
  onSwitchMode?: (mode: StudyModeId) => void;
  onSwitchScopeAll?: () => void;
  onOpenAddTerm?: () => void;
  onToggleStar?: (termId: string) => void;
  onSpeakTerm?: (term: string) => void;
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
    .normalize('NFD')
    .replace(/(\p{L})[\u0300-\u036f]+/gu, '$1')
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[\u2018\u2019']/g, "'")
    .replace(/[-_]+/g, ' ');
  if (stripPunctuation) {
    out = out
      .replace(/&/g, ' and ')
      .replace(/[^\p{L}\p{N}\p{Sm}πθΔΣΩαβγμ°\s']/gu, ' ');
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
export function maskWordInExample(termText: string, example?: string): ClozeResult | null {
  const target = termText.trim();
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
    const stem =
      target.length >= 5
        ? target.slice(0, -1)
        : target.endsWith('y') || target.endsWith('e')
        ? target.slice(0, -1)
        : target;
    const minMatchLen = Math.max(4, target.length - 1);
    const escapedStem = escapeRegExp(stem);
    const stemRegex = new RegExp(
      `(^|[^a-zA-Z0-9])(${escapedStem}[a-zA-Z]*)(?=$|[^a-zA-Z0-9])`,
      'gi'
    );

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

export function prioritizeTerms(
  pool: StudyTerm[],
  srsMap: Record<string, ShardSrsState>,
  limit?: number
): StudyTerm[] {
  const now = Date.now();
  const seen = new Set<string>();
  const due: StudyTerm[] = [];
  const later: StudyTerm[] = [];

  for (const item of pool) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (isShardDue(srsMap[item.id], now)) {
      due.push(item);
    } else {
      later.push(item);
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

export function selectSessionTerms(
  pool: StudyTerm[],
  srsMap: Record<string, ShardSrsState>,
  sessionSize: SessionSizeOption
): StudyTerm[] {
  if (pool.length === 0) return [];
  if (sessionSize === 'ALL') {
    return shuffleArray(prioritizeTerms(pool, srsMap));
  }
  const targetCount = sessionSize === '20' ? 20 : 10;
  return shuffleArray(prioritizeTerms(pool, srsMap, targetCount));
}

export function getTermDefinitionText(item: StudyTerm): string {
  return item.definition.trim() || item.plainEnglish?.trim() || '';
}

function getFieldText(
  item: StudyTerm,
  field: 'definition' | 'term' | 'example'
): string {
  if (field === 'term') return item.term.trim();
  if (field === 'example') return item.example?.trim() || getTermDefinitionText(item);
  return getTermDefinitionText(item);
}

export function getMatchRightText(item: StudyTerm): string {
  if (item.isMathFormula && item.example?.trim()) {
    return item.example.trim();
  }
  return getTermDefinitionText(item);
}

export function pickDistractors(
  target: StudyTerm,
  pool: StudyTerm[],
  count: number,
  field: 'definition' | 'term' | 'example' = 'definition'
): StudyTerm[] {
  const picked: StudyTerm[] = [];
  const seenIds = new Set<string>([target.id]);
  const targetNorm = normalizeCompare(getFieldText(target, field));
  const seenValues = new Set<string>(targetNorm ? [targetNorm] : []);

  for (const candidate of shuffleArray(pool)) {
    if (picked.length >= count) break;
    if (seenIds.has(candidate.id)) continue;
    const value = getFieldText(candidate, field);
    const norm = normalizeCompare(value);
    if (!norm || seenValues.has(norm)) continue;
    seenIds.add(candidate.id);
    seenValues.add(norm);
    picked.push(candidate);
  }

  return picked;
}

export function buildLearnPrompt(
  target: StudyTerm,
  pool: StudyTerm[],
  preferCloze = false
): LearnPrompt {
  const definitionText = getTermDefinitionText(target);
  const distinctPlainEnglish =
    target.plainEnglish?.trim() &&
    normalizeCompare(target.plainEnglish) !== normalizeCompare(definitionText)
      ? target.plainEnglish.trim()
      : undefined;

  const cloze =
    preferCloze && !target.isMathFormula
      ? maskWordInExample(target.term, target.example)
      : null;

  if (cloze) {
    const distractors = pickDistractors(target, pool, 3, 'term');
    if (distractors.length >= 1) {
      const options = shuffleArray([
        { id: target.id, label: target.term },
        ...distractors.map((d) => ({ id: d.id, label: d.term })),
      ]);

      return {
        kind: 'CLOZE_MCQ',
        promptTitle: 'Complete the context sentence with the matching term',
        promptSubtitle: definitionText || undefined,
        maskedExample: cloze.masked,
        options,
        correctOptionId: target.id,
      };
    }
  }

  const useFormulaDisplay = Boolean(target.isMathFormula && target.example?.trim());
  const optionField: 'example' | 'definition' = useFormulaDisplay ? 'example' : 'definition';
  const targetOptionLabel = getFieldText(target, optionField);

  if (targetOptionLabel) {
    const distractors = pickDistractors(target, pool, 3, optionField);
    if (distractors.length >= 1) {
      const options = shuffleArray([
        { id: target.id, label: targetOptionLabel },
        ...distractors.map((d) => ({ id: d.id, label: getFieldText(d, optionField) })),
      ]);

      return {
        kind: 'DEFINITION_MCQ',
        promptTitle: target.term,
        promptSubtitle: useFormulaDisplay
          ? definitionText || undefined
          : distinctPlainEnglish,
        options,
        correctOptionId: target.id,
      };
    }
  }

  // Fallback to inline WRITE prompt when pool has < 2 distinct options (1 term or duplicate definitions)
  const fallbackCloze = !target.isMathFormula
    ? maskWordInExample(target.term, target.example) ??
      (target.sourceContext ? maskWordInExample(target.term, target.sourceContext) : null)
    : null;

  return {
    kind: 'WRITE',
    promptTitle: definitionText || (fallbackCloze ? 'Complete the context sentence' : target.term),
    promptSubtitle: distinctPlainEnglish,
    maskedExample: fallbackCloze?.masked,
    formulaDisplay: target.isMathFormula ? target.example?.trim() || undefined : undefined,
    options: [],
    correctOptionId: target.id,
  };
}

export function buildMatchPairs(
  pool: StudyTerm[],
  srsMap: Record<string, ShardSrsState>,
  maxPairs = 6
): StudyTerm[] {
  const now = Date.now();
  const dueBucket = shuffleArray(pool.filter((item) => isShardDue(srsMap[item.id], now)));
  const laterBucket = shuffleArray(pool.filter((item) => !isShardDue(srsMap[item.id], now)));
  const candidates = [...dueBucket, ...laterBucket];

  const selected: StudyTerm[] = [];
  const seenIds = new Set<string>();
  const seenTerms = new Set<string>();
  const seenRights = new Set<string>();

  for (const item of candidates) {
    if (selected.length >= maxPairs) break;
    if (seenIds.has(item.id)) continue;

    const normTerm = normalizeCompare(item.term);
    const normRight = normalizeCompare(getMatchRightText(item));
    if (!normTerm || !normRight) continue;
    if (seenTerms.has(normTerm) || seenRights.has(normRight)) continue;

    seenIds.add(item.id);
    seenTerms.add(normTerm);
    seenRights.add(normRight);
    selected.push(item);
  }

  return selected;
}

function getAcceptedTargets(item: StudyTerm): string[] {
  const raw = item.term.trim();
  if (!raw) return [];

  const targets = [raw];
  const noParens = raw.replace(/\([^)]*\)/g, '').trim();
  if (noParens && noParens !== raw) {
    targets.push(noParens);
  }

  if (item.isMathFormula) {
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

export function gradeWrittenAnswer(userInput: string, item: StudyTerm): WriteGradeResult {
  const isMath = Boolean(item.isMathFormula);
  const normUser = normalizeRecallAnswer(userInput, isMath);

  if (!normUser) {
    return {
      correct: false,
      status: 'WRONG',
      distance: item.term.length,
      acceptedTarget: item.term,
    };
  }

  const candidates = getAcceptedTargets(item);
  let bestDistance = Number.MAX_SAFE_INTEGER;

  for (const candidate of candidates) {
    const normCandidate = normalizeRecallAnswer(candidate, isMath);
    if (!normCandidate) continue;

    if (normUser === normCandidate) {
      return {
        correct: true,
        status: 'EXACT',
        distance: 0,
        acceptedTarget: item.term,
      };
    }

    const dist = levenshteinDistance(normUser, normCandidate);
    if (dist < bestDistance) bestDistance = dist;

    if (normCandidate.length >= 4 && dist <= 1) {
      return {
        correct: true,
        status: 'NEAR_MATCH',
        distance: dist,
        acceptedTarget: item.term,
      };
    }
  }

  return {
    correct: false,
    status: 'WRONG',
    distance: bestDistance,
    acceptedTarget: item.term,
  };
}

export function buildWriteHint(item: StudyTerm): {
  letterMask: string;
  synonyms?: string;
  maskedExample?: string;
} {
  const displayTarget = item.isMathFormula
    ? item.term.replace(/\([^)]*\)/g, '').trim() || item.term
    : item.term.trim();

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

  const synonyms =
    item.synonyms && item.synonyms.trim().length > 0 ? item.synonyms.trim() : undefined;
  const maskedExample = !item.isMathFormula
    ? maskWordInExample(item.term, item.example)?.masked
    : undefined;

  return { letterMask, synonyms, maskedExample };
}

export function buildTestQuestions(
  pool: StudyTerm[],
  count: number,
  enabledTypes: TestQuestionType[]
): TestQuestionItem[] {
  if (pool.length === 0) return [];
  const safeTypes: TestQuestionType[] = enabledTypes.length > 0 ? enabledTypes : ['MCQ'];
  const selected = shuffleArray(pool).slice(0, Math.min(count, pool.length));

  const assignedTypes = shuffleArray(
    selected.map((_, idx) => safeTypes[idx % safeTypes.length])
  );

  return selected.map((term, idx) => {
    const isMath = Boolean(term.isMathFormula && term.example?.trim());
    const field: 'example' | 'definition' = isMath ? 'example' : 'definition';
    const targetAnswerDisplay = getFieldText(term, field) || term.term;
    const definitionText = getTermDefinitionText(term);

    let chosenType: TestQuestionType =
      term.isMathFormula && assignedTypes[idx] === 'WRITE'
        ? safeTypes.includes('MCQ')
          ? 'MCQ'
          : safeTypes.includes('TRUE_FALSE')
          ? 'TRUE_FALSE'
          : 'WRITE'
        : assignedTypes[idx];

    if (chosenType === 'MCQ') {
      const distractors = pickDistractors(term, pool, 3, field);
      const options = getFieldText(term, field)
        ? shuffleArray([
            { id: term.id, label: getFieldText(term, field) },
            ...distractors.map((d) => ({ id: d.id, label: getFieldText(d, field) })),
          ])
        : [];

      if (options.length >= 2) {
        return {
          id: `test-${idx}-${term.id}`,
          term,
          type: 'MCQ',
          promptTitle: term.term,
          promptSubtext: isMath ? definitionText || undefined : undefined,
          options,
          correctValue: term.id,
          correctDisplay: targetAnswerDisplay,
        };
      }

      // Fewer than 2 distinct MCQ options in this set -> adapt cleanly
      chosenType = term.isMathFormula ? 'TRUE_FALSE' : 'WRITE';
    }

    if (chosenType === 'TRUE_FALSE') {
      const makeTrue = Math.random() >= 0.48;
      const distractors = makeTrue ? [] : pickDistractors(term, pool, 1, field);
      const actuallyTrue = makeTrue || distractors.length === 0;
      const statement = actuallyTrue
        ? targetAnswerDisplay
        : getFieldText(distractors[0], field) || targetAnswerDisplay;

      return {
        id: `test-${idx}-${term.id}`,
        term,
        type: 'TRUE_FALSE',
        promptTitle: term.term,
        promptSubtext: isMath && actuallyTrue ? definitionText || undefined : undefined,
        tfStatement: statement,
        options: [
          { id: 'TRUE', label: 'TRUE — Matches term' },
          { id: 'FALSE', label: 'FALSE — Mismatch' },
        ],
        correctValue: actuallyTrue ? 'TRUE' : 'FALSE',
        correctDisplay: targetAnswerDisplay,
      };
    }

    // WRITE
    const cloze = !term.isMathFormula ? maskWordInExample(term.term, term.example) : null;
    const distinctPlain =
      term.plainEnglish?.trim() &&
      normalizeCompare(term.plainEnglish) !== normalizeCompare(definitionText)
        ? term.plainEnglish.trim()
        : undefined;

    return {
      id: `test-${idx}-${term.id}`,
      term,
      type: 'WRITE',
      promptTitle: definitionText || term.term,
      promptSubtext: isMath
        ? term.example?.trim()
        : cloze?.masked ?? distinctPlain,
      correctValue: term.term,
      correctDisplay: term.term,
    };
  });
}

export function deduplicateRecallResults(
  results: Array<{ termId: string; correct: boolean }>
): Array<{ termId: string; correct: boolean }> {
  const map = new Map<string, boolean>();
  for (const r of results) {
    if (!map.has(r.termId)) {
      map.set(r.termId, r.correct);
    }
  }
  return Array.from(map.entries()).map(([termId, correct]) => ({ termId, correct }));
}

export function formatMatchMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '--';
  return `${(ms / 1000).toFixed(1)}s`;
}
