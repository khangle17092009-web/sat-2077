import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  Volume2,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../../store/AppContext';
import { sfx } from '../../../lib/sfx';
import { speakEnglishTerm } from '../../../lib/studySetUtils';
import { SPRING_BOUNCE, SPRING_UI, TAP_SCALE } from '../../../lib/motion';
import { CyberPanel } from '../../../components/ui/CyberPanel';
import { CyberButton } from '../../../components/ui/CyberButton';
import { MathText } from '../../../components/ui/MathText';
import type { StudyTerm } from '../../../types/sat';
import { ShardImage } from '../ShardImage';
import {
  buildTestQuestions,
  deduplicateRecallResults,
  getTermDefinitionText,
  gradeWrittenAnswer,
  KATEX_SAFE_WRAPPER,
  normalizeCompare,
  type StudyModeCommonProps,
  type TestQuestionItem,
  type TestQuestionType,
} from './recallUtils';

interface GradedTestItem {
  question: TestQuestionItem;
  userAnswer: string;
  correct: boolean;
  nearMatch?: boolean;
}

type TestCountOption = 5 | 10 | 20 | 'ALL';

const COUNT_OPTIONS = [5, 10, 20, 'ALL'] as const;

function resolveCountFromSessionSize(
  size: StudyModeCommonProps['sessionSize']
): TestCountOption {
  if (size === 'ALL') return 'ALL';
  return size === '20' ? 20 : 10;
}

function formatTestQuestionType(type: TestQuestionType): string {
  return type === 'TRUE_FALSE' ? 'TRUE/FALSE' : type;
}

export function TestMode({
  studySet,
  scope,
  sessionSize,
  pool,
  allSetTerms,
  onExit,
  onSwitchScopeAll,
  onOpenAddTerm,
  onToggleStar,
  onSpeakTerm,
}: StudyModeCommonProps) {
  const { recordRecallResult } = useApp();
  const prefersReduced = useReducedMotion() ?? false;

  const isMathOnlyPool = useMemo(
    () => pool.length > 0 && pool.every((t) => Boolean(t.isMathFormula)),
    [pool]
  );

  const [questionCount, setQuestionCount] = useState<TestCountOption>(() =>
    resolveCountFromSessionSize(sessionSize)
  );
  const [selectedTypes, setSelectedTypes] = useState<TestQuestionType[]>([
    'MCQ',
    'TRUE_FALSE',
    'WRITE',
  ]);
  const [questions, setQuestions] = useState<TestQuestionItem[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [gradedItems, setGradedItems] = useState<GradedTestItem[] | null>(null);
  const [xpEarned, setXpEarned] = useState(0);

  const submittedRef = useRef(false);
  const topRef = useRef<HTMLDivElement>(null);
  const lastSessionSyncKeyRef = useRef<string | null>(null);
  const lastSeedMetaRef = useRef<{ key: string; len: number } | null>(null);

  const speakTerm = useCallback(
    (termText: string) => {
      if (onSpeakTerm) {
        onSpeakTerm(termText);
      } else {
        speakEnglishTerm(termText);
      }
    },
    [onSpeakTerm]
  );

  const effectiveTypes = useMemo<TestQuestionType[]>(() => {
    const filtered = isMathOnlyPool
      ? selectedTypes.filter((t) => t !== 'WRITE')
      : selectedTypes;
    return filtered.length > 0 ? filtered : ['MCQ'];
  }, [isMathOnlyPool, selectedTypes]);

  const generateTest = useCallback(
    (
      seedTerms?: StudyTerm[],
      customCount?: TestCountOption,
      customTypes?: TestQuestionType[]
    ) => {
      const sourcePool = seedTerms && seedTerms.length > 0 ? seedTerms : pool;
      const resolvedOption = customCount ?? questionCount;
      const targetCount =
        seedTerms && seedTerms.length > 0
          ? seedTerms.length
          : resolvedOption === 'ALL'
          ? sourcePool.length
          : resolvedOption;
      const typesToUse = customTypes ?? effectiveTypes;

      submittedRef.current = false;
      setAnswers({});
      setGradedItems(null);
      setXpEarned(0);
      setQuestions(buildTestQuestions(sourcePool, targetCount, typesToUse));
    },
    [pool, questionCount, effectiveTypes]
  );

  useEffect(() => {
    const sessionSyncKey = `${studySet.id}::${sessionSize}`;
    const sessionChanged = lastSessionSyncKeyRef.current !== sessionSyncKey;
    let countForReseed: TestCountOption | undefined;
    if (sessionChanged) {
      lastSessionSyncKeyRef.current = sessionSyncKey;
      const resolvedCount = resolveCountFromSessionSize(sessionSize);
      setQuestionCount(resolvedCount);
      countForReseed = resolvedCount;
    }

    const key = `${studySet.id}::${scope}::${sessionSize}::${isMathOnlyPool}`;
    const prev = lastSeedMetaRef.current;
    const shouldReseed =
      sessionChanged ||
      !prev ||
      prev.key !== key ||
      (prev.len === 0 && pool.length > 0) ||
      (!submittedRef.current && prev.len !== pool.length);

    lastSeedMetaRef.current = { key, len: pool.length };
    if (shouldReseed) {
      generateTest(undefined, countForReseed, effectiveTypes);
    }
  }, [
    studySet.id,
    scope,
    sessionSize,
    pool.length,
    isMathOnlyPool,
    effectiveTypes,
    generateTest,
  ]);

  const handleCountChange = (nextCount: TestCountOption) => {
    sfx.click();
    setQuestionCount(nextCount);
    generateTest(undefined, nextCount, effectiveTypes);
  };

  const handleToggleType = (type: TestQuestionType) => {
    if (type === 'WRITE' && isMathOnlyPool) return;
    sfx.click();

    const exists = selectedTypes.includes(type);
    const nextTypes = exists
      ? selectedTypes.filter((t) => t !== type)
      : [...selectedTypes, type];

    const validNext = isMathOnlyPool
      ? nextTypes.filter((t) => t !== 'WRITE')
      : nextTypes;
    if (validNext.length === 0) return;

    setSelectedTypes(nextTypes);
    generateTest(undefined, questionCount, validNext);
  };

  const handleSubmitTest = (e: React.FormEvent) => {
    e.preventDefault();
    if (questions.length === 0 || gradedItems !== null) return;

    const evaluated: GradedTestItem[] = questions.map((q) => {
      const raw = answers[q.id] ?? '';
      if (q.type === 'WRITE') {
        const grade = gradeWrittenAnswer(raw, q.term);
        return {
          question: q,
          userAnswer: raw.trim(),
          correct: grade.correct,
          nearMatch: grade.status === 'NEAR_MATCH',
        };
      }
      return {
        question: q,
        userAnswer: raw,
        correct: raw === q.correctValue,
      };
    });

    const correctCount = evaluated.filter((item) => item.correct).length;
    const computedXp = correctCount * 10 + (correctCount > 0 ? 15 : 5);

    setGradedItems(evaluated);
    setXpEarned(computedXp);

    if (correctCount === evaluated.length) sfx.levelUp();
    else if (correctCount > 0) sfx.correct();
    else sfx.error();

    if (!submittedRef.current) {
      submittedRef.current = true;
      const uniqueResults = deduplicateRecallResults(
        evaluated.map((item) => ({
          termId: item.question.term.id,
          correct: item.correct,
        }))
      );
      if (uniqueResults.length > 0) {
        recordRecallResult(uniqueResults, computedXp);
      }
    }

    topRef.current?.scrollIntoView({
      behavior: prefersReduced ? 'auto' : 'smooth',
      block: 'start',
    });
  };

  if (pool.length === 0) {
    const isStarredEmpty = scope === 'STARRED' && allSetTerms.length > 0;
    return (
      <CyberPanel accent="magenta" title="TEST // DIAGNOSTIC QUIZ" className="mx-auto w-full min-w-0 max-w-3xl">
        <div className="space-y-4 p-6 text-center sm:p-8">
          <ClipboardCheck className="mx-auto h-10 w-10 text-[#FF5FA3]" />
          <h2 className="hud-display break-words text-xl font-bold text-white [overflow-wrap:anywhere]">
            {isStarredEmpty ? '0 STARRED TERMS IN THIS SET' : 'NO TERMS IN THIS SET YET'}
          </h2>
          <p className="mx-auto max-w-md break-words text-sm text-[#CBD5E1] [overflow-wrap:anywhere]">
            {isStarredEmpty
              ? `No starred terms in "${studySet.title}". Study all terms in this set or star terms first.`
              : `Add vocabulary or formula terms to "${studySet.title}" to generate a diagnostic test.`}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {isStarredEmpty && onSwitchScopeAll && (
              <CyberButton variant="primary" className="min-h-[44px]" onClick={onSwitchScopeAll}>
                <Sparkles className="h-4 w-4" /> STUDY ALL TERMS ({allSetTerms.length})
              </CyberButton>
            )}
            {!isStarredEmpty && onOpenAddTerm && (
              <CyberButton variant="primary" className="min-h-[44px]" onClick={onOpenAddTerm}>
                <Plus className="h-4 w-4" /> + ADD TERM
              </CyberButton>
            )}
            <CyberButton variant="ghost" className="min-h-[44px]" onClick={onExit}>
              <ArrowLeft className="h-4 w-4" /> BACK TO STUDY SET
            </CyberButton>
          </div>
        </div>
      </CyberPanel>
    );
  }

  const answeredCount = questions.filter((q) => (answers[q.id] ?? '').trim().length > 0).length;

  // Results Breakdown View
  if (gradedItems !== null) {
    const total = gradedItems.length;
    const correctCount = gradedItems.filter((i) => i.correct).length;
    const pct = total > 0 ? Math.round((correctCount / total) * 100) : 0;
    const missedTerms = gradedItems.filter((i) => !i.correct).map((i) => i.question.term);
    const summaryAccent = pct >= 80 ? 'green' : pct >= 50 ? 'yellow' : 'crimson';

    return (
      <div ref={topRef} className="mx-auto w-full min-w-0 max-w-3xl space-y-4">
        <motion.div
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={prefersReduced ? { duration: 0.1 } : SPRING_BOUNCE}
        >
          <CyberPanel accent={summaryAccent} title="TEST // DIAGNOSTIC REPORT">
            <div className="space-y-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="font-mono text-xs text-[#CBD5E1]">TEST SCORE</div>
                  <div className="hud-display mt-1 text-3xl font-extrabold tabular-nums text-white sm:text-4xl">
                    {pct}%{' '}
                    <span className="font-mono text-base font-semibold text-[#CBD5E1]">
                      ({correctCount} / {total})
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <div className="spatial-subcard rounded-xl px-3.5 py-2 text-center">
                    <div className="font-mono text-[10px] text-[#CBD5E1]">XP EARNED</div>
                    <div className="font-mono text-base font-bold tabular-nums text-[#FCEE09]">
                      +{xpEarned}
                    </div>
                  </div>
                  <div className="spatial-subcard rounded-xl px-3.5 py-2 text-center">
                    <div className="font-mono text-[10px] text-[#CBD5E1]">MISSED</div>
                    <div className="font-mono text-base font-bold tabular-nums text-[#FF6B8B]">
                      {missedTerms.length}
                    </div>
                  </div>
                </div>
              </div>

              <div aria-live="polite" className="flex flex-wrap gap-2.5">
                {missedTerms.length > 0 && (
                  <CyberButton
                    variant="primary"
                    className="min-h-[44px]"
                    onClick={() => generateTest(missedTerms)}
                  >
                    <RotateCcw className="h-4 w-4" /> RETRY MISSED ({missedTerms.length})
                  </CyberButton>
                )}
                <CyberButton
                  variant="cyan"
                  className="min-h-[44px]"
                  onClick={() => generateTest()}
                >
                  <Sparkles className="h-4 w-4" /> NEW TEST
                </CyberButton>
                <CyberButton variant="ghost" className="min-h-[44px]" onClick={onExit}>
                  <ArrowLeft className="h-4 w-4" /> BACK TO STUDY SET
                </CyberButton>
              </div>
            </div>
          </CyberPanel>
        </motion.div>

        {/* Item-by-Item Breakdown */}
        <div className="space-y-3">
          {gradedItems.map((item, idx) => {
            const q = item.question;
            const liveTerm = allSetTerms.find((t) => t.id === q.term.id) ?? q.term;
            const userOptionLabel =
              q.type === 'WRITE'
                ? item.userAnswer || '(Blank)'
                : q.options?.find((o) => o.id === item.userAnswer)?.label ?? '(Unanswered)';

            return (
              <CyberPanel
                key={q.id}
                accent={item.correct ? 'green' : 'crimson'}
                title={`Q${String(idx + 1).padStart(2, '0')} // ${formatTestQuestionType(q.type)}`}
                rightSlot={
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => speakTerm(liveTerm.term)}
                      aria-label={`Pronounce ${liveTerm.term}`}
                      className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/[0.05] text-[#00F0FF] transition-colors hover:border-[#00F0FF]/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                    {onToggleStar && (
                      <button
                        type="button"
                        aria-pressed={Boolean(liveTerm.starred)}
                        aria-label={
                          liveTerm.starred
                            ? `Unstar ${liveTerm.term}`
                            : `Star ${liveTerm.term}`
                        }
                        onClick={() => onToggleStar(liveTerm.id)}
                        className={`touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                          liveTerm.starred
                            ? 'border-[#FCEE09]/60 bg-[#FCEE09]/15 text-[#FCEE09]'
                            : 'border-white/15 bg-white/[0.05] text-[#CBD5E1] hover:text-[#FCEE09]'
                        }`}
                      >
                        <Star className={`h-4 w-4 ${liveTerm.starred ? 'fill-current' : ''}`} />
                      </button>
                    )}
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono text-xs font-bold ${
                        item.correct ? 'text-[#00FF9F]' : 'text-[#FF6B8B]'
                      }`}
                    >
                      {item.correct ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          {item.nearMatch ? 'CORRECT (TYPO)' : 'CORRECT'}
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4" /> INCORRECT
                        </>
                      )}
                    </span>
                  </div>
                }
              >
                <div className="min-w-0 space-y-3 p-4">
                  <div className="min-w-0 break-words font-mono text-base font-bold text-[#FCEE09] [overflow-wrap:anywhere]">
                    <MathText text={q.promptTitle} className={KATEX_SAFE_WRAPPER} />
                  </div>
                  {q.tfStatement && (
                    <div
                      className={`spatial-subcard min-w-0 break-words rounded-xl px-3 py-2 text-sm text-[#F8FAFC] [overflow-wrap:anywhere] ${KATEX_SAFE_WRAPPER}`}
                    >
                      <MathText text={q.tfStatement} />
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div
                      className={`min-w-0 rounded-xl border p-3 ${
                        item.correct
                          ? 'border-[#00FF9F]/45 bg-[#00FF9F]/[0.08]'
                          : 'border-[#FF003C]/50 bg-[#FF003C]/[0.10]'
                      }`}
                    >
                      <div className="font-mono text-[10px] text-[#CBD5E1]">YOUR RESPONSE</div>
                      <div
                        className={`mt-1 min-w-0 break-words text-sm text-white [overflow-wrap:anywhere] ${KATEX_SAFE_WRAPPER}`}
                      >
                        <MathText text={userOptionLabel} />
                      </div>
                    </div>

                    <div className="spatial-subcard min-w-0 rounded-xl border-[#00FF9F]/35 p-3">
                      <div className="font-mono text-[10px] text-[#00FF9F]">CORRECT ANSWER</div>
                      <div
                        className={`mt-1 min-w-0 break-words text-sm text-white [overflow-wrap:anywhere] ${KATEX_SAFE_WRAPPER}`}
                      >
                        <MathText
                          text={
                            q.type === 'TRUE_FALSE'
                              ? `${q.correctValue} (${q.correctDisplay})`
                              : q.correctDisplay
                          }
                        />
                      </div>
                    </div>
                  </div>

                  {(liveTerm.imageId ||
                    liveTerm.imageUrl ||
                    (liveTerm.plainEnglish &&
                      normalizeCompare(liveTerm.plainEnglish) !==
                        normalizeCompare(getTermDefinitionText(liveTerm))) ||
                    (liveTerm.synonyms && liveTerm.synonyms.trim().length > 0) ||
                    (liveTerm.example && liveTerm.example.trim().length > 0) ||
                    (liveTerm.sourceContext && liveTerm.sourceContext.trim().length > 0)) && (
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1 space-y-2">
                        {liveTerm.plainEnglish &&
                          normalizeCompare(liveTerm.plainEnglish) !==
                            normalizeCompare(getTermDefinitionText(liveTerm)) && (
                            <div className="break-words [overflow-wrap:anywhere] text-xs text-[#CBD5E1]">
                              <span className="font-mono text-[#00F0FF]">Plain English: </span>
                              {liveTerm.plainEnglish}
                            </div>
                          )}
                        {liveTerm.synonyms && liveTerm.synonyms.trim().length > 0 && (
                          <div className="break-words [overflow-wrap:anywhere] font-mono text-xs text-[#CBD5E1]">
                            <span className="text-[#00F0FF]">Synonyms: </span>
                            {liveTerm.synonyms}
                          </div>
                        )}
                        {liveTerm.example && liveTerm.example.trim().length > 0 && !liveTerm.isMathFormula && (
                          <div
                            className={`rounded-lg bg-black/25 px-3 py-2 text-xs text-[#CBD5E1] ${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}
                          >
                            <MathText text={liveTerm.example} />
                          </div>
                        )}
                        {liveTerm.sourceContext && liveTerm.sourceContext.trim().length > 0 && (
                          <div className="min-w-0 break-words rounded-lg border-l-2 border-l-[#FF2A85] bg-black/20 px-3 py-2 text-xs text-[#CBD5E1] [overflow-wrap:anywhere]">
                            <span className="mr-1.5 font-mono text-[10px] uppercase text-[#FF5FA3]">
                              STUDY CONTEXT:
                            </span>
                            <span className="italic">&ldquo;{liveTerm.sourceContext}&rdquo;</span>
                          </div>
                        )}
                      </div>
                      {(liveTerm.imageId || liveTerm.imageUrl) && (
                        <ShardImage
                          imageId={liveTerm.imageId}
                          imageUrl={liveTerm.imageUrl}
                          alt={liveTerm.term}
                          variant="inline"
                        />
                      )}
                    </div>
                  )}
                </div>
              </CyberPanel>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div ref={topRef} className="mx-auto w-full min-w-0 max-w-3xl space-y-4">
      {/* Test Config Bar */}
      <CyberPanel
        accent="magenta"
        title="TEST // MIXED ASSESSMENT"
        rightSlot={
          <span className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 font-mono text-xs tabular-nums text-[#F8FAFC]">
            {answeredCount} / {questions.length} ANSWERED
          </span>
        }
      >
        <div className="border-b border-white/10 bg-[#0a0510]/40 px-4 py-2 text-xs text-[#CBD5E1] break-words [overflow-wrap:anywhere]">
          {studySet.title} • Configure question mix &amp; submit full sheet
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-[#CBD5E1]">COUNT:</span>
            {COUNT_OPTIONS.map((cnt) => {
              const active = questionCount === cnt;
              return (
                <motion.button
                  key={cnt}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleCountChange(cnt)}
                  whileTap={prefersReduced ? undefined : TAP_SCALE}
                  transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                  className={`touch-manipulation min-h-[44px] min-w-[44px] cursor-pointer rounded-xl px-3 font-mono text-xs font-bold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                    active
                      ? 'border border-[#FF2A85]/70 bg-[#FF2A85]/20 text-white'
                      : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  {cnt}
                </motion.button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-[#CBD5E1]">TYPES:</span>
            {(
              [
                { id: 'MCQ', label: 'MCQ' },
                { id: 'TRUE_FALSE', label: 'TRUE/FALSE' },
                { id: 'WRITE', label: 'WRITE' },
              ] as const
            ).map((t) => {
              const disabled = t.id === 'WRITE' && isMathOnlyPool;
              const active = !disabled && effectiveTypes.includes(t.id);
              return (
                <motion.button
                  key={t.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => handleToggleType(t.id)}
                  whileTap={disabled || prefersReduced ? undefined : TAP_SCALE}
                  transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                  className={`touch-manipulation min-h-[44px] cursor-pointer rounded-xl px-3 font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] disabled:cursor-not-allowed disabled:opacity-45 ${
                    active
                      ? 'border border-[#00F0FF]/65 bg-[#00F0FF]/18 text-[#00F0FF]'
                      : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  {t.label}
                </motion.button>
              );
            })}
            {isMathOnlyPool && (
              <span className="rounded-lg border border-[#FCEE09]/35 bg-[#FCEE09]/10 px-2.5 py-1 font-mono text-[11px] text-[#FCEE09]">
                MCQ &amp; True/False for Math Formulas
              </span>
            )}
          </div>
        </div>
      </CyberPanel>

      {/* Questions Form */}
      <form onSubmit={handleSubmitTest} className="space-y-4">
        {questions.map((q, idx) => {
          const val = answers[q.id] ?? '';
          const liveTerm = allSetTerms.find((t) => t.id === q.term.id) ?? q.term;
          return (
            <CyberPanel
              key={q.id}
              accent="cyan"
              title={`Q${String(idx + 1).padStart(2, '0')} // ${formatTestQuestionType(q.type)}`}
              rightSlot={
                <div className="flex items-center gap-2">
                  {q.type !== 'WRITE' && (
                    <button
                      type="button"
                      onClick={() => speakTerm(liveTerm.term)}
                      aria-label={`Pronounce ${liveTerm.term}`}
                      className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/[0.05] text-[#00F0FF] transition-colors hover:border-[#00F0FF]/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  )}
                  {onToggleStar && (
                    <button
                      type="button"
                      aria-pressed={Boolean(liveTerm.starred)}
                      aria-label={
                        q.type === 'WRITE'
                          ? liveTerm.starred
                            ? 'Unstar term'
                            : 'Star term'
                          : liveTerm.starred
                          ? `Unstar ${liveTerm.term}`
                          : `Star ${liveTerm.term}`
                      }
                      onClick={() => onToggleStar(liveTerm.id)}
                      className={`touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                        liveTerm.starred
                          ? 'border-[#FCEE09]/60 bg-[#FCEE09]/15 text-[#FCEE09]'
                          : 'border-white/15 bg-white/[0.05] text-[#CBD5E1] hover:text-[#FCEE09]'
                      }`}
                    >
                      <Star className={`h-4 w-4 ${liveTerm.starred ? 'fill-current' : ''}`} />
                    </button>
                  )}
                </div>
              }
            >
              <div className="min-w-0 space-y-3 p-4 sm:p-5">
                {q.type === 'WRITE' ? (
                  <div className="min-w-0 space-y-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="min-w-0 break-words text-base font-bold text-white [overflow-wrap:anywhere] sm:text-lg">
                          <MathText text={q.promptTitle} className={KATEX_SAFE_WRAPPER} />
                        </div>
                        {q.term.isMathFormula && q.promptSubtext && (
                          <div className="min-w-0 break-words rounded-lg border-l-2 border-[#00F0FF]/60 bg-white/[0.04] px-3 py-2 text-sm text-[#CBD5E1] [overflow-wrap:anywhere]">
                            <MathText text={q.promptSubtext} className={KATEX_SAFE_WRAPPER} />
                          </div>
                        )}
                      </div>
                      {(q.term.imageId || q.term.imageUrl) && (
                        <ShardImage
                          imageId={q.term.imageId}
                          imageUrl={q.term.imageUrl}
                          alt="Visual recall cue"
                          variant="inline"
                        />
                      )}
                    </div>
                    <div>
                      <label
                        htmlFor={`test-write-${q.id}`}
                        className="mb-1.5 block font-mono text-xs text-[#CBD5E1]"
                      >
                        TYPE MATCHING TERM
                      </label>
                      <input
                        id={`test-write-${q.id}`}
                        type="text"
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        value={val}
                        onChange={(e) =>
                          setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        placeholder="Type your answer..."
                        className="min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2.5 text-base text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] sm:text-sm"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="min-w-0 space-y-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1">
                        <div className="hud-display min-w-0 break-words text-lg font-extrabold text-[#FCEE09] [overflow-wrap:anywhere] sm:text-xl">
                          <MathText text={q.promptTitle} className={KATEX_SAFE_WRAPPER} />
                        </div>
                      </div>
                      {(q.term.imageId || q.term.imageUrl) && (
                        <ShardImage
                          imageId={q.term.imageId}
                          imageUrl={q.term.imageUrl}
                          alt="Visual recall cue"
                          variant="inline"
                        />
                      )}
                    </div>

                    {q.type === 'TRUE_FALSE' && q.tfStatement && (
                      <div
                        className={`spatial-subcard min-w-0 break-words rounded-xl p-3.5 text-sm text-[#F8FAFC] [overflow-wrap:anywhere] ${KATEX_SAFE_WRAPPER}`}
                      >
                        <MathText text={q.tfStatement} />
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {q.options?.map((opt) => {
                        const isSelected = val === opt.id;
                        return (
                          <motion.button
                            key={opt.id}
                            type="button"
                            data-test-choice="true"
                            aria-pressed={isSelected}
                            onClick={() => {
                              sfx.click();
                              setAnswers((prev) => ({ ...prev, [q.id]: opt.id }));
                            }}
                            whileTap={prefersReduced ? undefined : TAP_SCALE}
                            transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                            className={`touch-manipulation flex min-h-[48px] w-full min-w-0 cursor-pointer items-center gap-3 rounded-xl p-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                              isSelected
                                ? 'border border-[#00F0FF]/75 bg-[#00F0FF]/[0.16] text-white shadow-[0_0_14px_rgba(0,240,255,0.16)]'
                                : 'spatial-subcard text-[#F8FAFC] hover:border-[#00F0FF]/50 hover:bg-white/[0.08]'
                            }`}
                          >
                            <div
                              className={`min-w-0 flex-1 break-words [overflow-wrap:anywhere] ${KATEX_SAFE_WRAPPER}`}
                            >
                              <MathText text={opt.label} className="text-sm font-medium" />
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </CyberPanel>
          );
        })}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <CyberButton type="button" variant="ghost" className="min-h-[44px]" onClick={onExit}>
            <ArrowLeft className="h-4 w-4" /> BACK TO STUDY SET
          </CyberButton>
          <CyberButton type="submit" variant="primary" size="lg" className="min-h-[48px]">
            <ClipboardCheck className="h-4 w-4" /> SUBMIT TEST ({answeredCount}/{questions.length})
          </CyberButton>
        </div>
      </form>
    </div>
  );
}
