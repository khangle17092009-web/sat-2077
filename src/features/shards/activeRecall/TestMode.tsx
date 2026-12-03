import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  ClipboardCheck,
  Plus,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../../store/AppContext';
import { sfx } from '../../../lib/sfx';
import { SPRING_BOUNCE, SPRING_UI, TAP_SCALE } from '../../../lib/motion';
import { CyberPanel } from '../../../components/ui/CyberPanel';
import { CyberButton } from '../../../components/ui/CyberButton';
import { MathText } from '../../../components/ui/MathText';
import type { MemoryShard } from '../../../types/sat';
import { ShardImage } from '../ShardImage';
import {
  buildTestQuestions,
  deduplicateRecallResults,
  gradeWrittenAnswer,
  KATEX_SAFE_WRAPPER,
  maskWordInExample,
  type RecallModeCommonProps,
  type TestQuestionItem,
  type TestQuestionType,
} from './recallUtils';

interface GradedTestItem {
  question: TestQuestionItem;
  userAnswer: string;
  correct: boolean;
  nearMatch?: boolean;
}

const COUNT_OPTIONS = [5, 10, 20] as const;

export function TestMode({
  tier,
  scope,
  sessionSize,
  pool,
  tierShards,
  allShards,
  onExit,
  onSwitchScopeAll,
  onOpenCreateCustom,
  onSwitchTier,
}: RecallModeCommonProps) {
  const { recordRecallResult } = useApp();
  const prefersReduced = useReducedMotion() ?? false;

  const isMathOnlyPool = useMemo(
    () =>
      tier === 'MATH_FORMULA' ||
      (pool.length > 0 && pool.every((s) => s.tier === 'MATH_FORMULA')),
    [tier, pool]
  );

  const [questionCount, setQuestionCount] = useState<5 | 10 | 20>(
    sessionSize === '20' ? 20 : 10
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
  const lastSeedMetaRef = useRef<{ key: string; len: number } | null>(null);

  const effectiveTypes = useMemo<TestQuestionType[]>(() => {
    const filtered = isMathOnlyPool
      ? selectedTypes.filter((t) => t !== 'WRITE')
      : selectedTypes;
    return filtered.length > 0 ? filtered : ['MCQ'];
  }, [isMathOnlyPool, selectedTypes]);

  const generateTest = useCallback(
    (seedShards?: MemoryShard[], customCount?: 5 | 10 | 20, customTypes?: TestQuestionType[]) => {
      const sourcePool = seedShards && seedShards.length > 0 ? seedShards : pool;
      const targetCount = seedShards && seedShards.length > 0 ? seedShards.length : customCount ?? questionCount;
      const typesToUse = customTypes ?? effectiveTypes;

      submittedRef.current = false;
      setAnswers({});
      setGradedItems(null);
      setXpEarned(0);
      setQuestions(buildTestQuestions(sourcePool, allShards, targetCount, typesToUse));
    },
    [pool, questionCount, effectiveTypes, allShards]
  );

  useEffect(() => {
    const key = `${tier}::${scope}::${isMathOnlyPool}`;
    const prev = lastSeedMetaRef.current;
    const shouldReseed =
      !prev ||
      prev.key !== key ||
      (prev.len === 0 && pool.length > 0) ||
      (tier === 'CUSTOM' && !submittedRef.current && prev.len !== pool.length);

    lastSeedMetaRef.current = { key, len: pool.length };
    if (shouldReseed) {
      generateTest();
    }
  }, [tier, scope, pool.length, isMathOnlyPool, generateTest]);

  const handleCountChange = (nextCount: 5 | 10 | 20) => {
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
    if (validNext.length === 0) return; // keep at least 1 active type

    setSelectedTypes(nextTypes);
    generateTest(undefined, questionCount, validNext);
  };

  const handleSubmitTest = (e: React.FormEvent) => {
    e.preventDefault();
    if (questions.length === 0 || gradedItems !== null) return;

    const evaluated: GradedTestItem[] = questions.map((q) => {
      const raw = answers[q.id] ?? '';
      if (q.type === 'WRITE') {
        const grade = gradeWrittenAnswer(raw, q.shard);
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
          shardId: item.question.shard.id,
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
    return (
      <CyberPanel accent="magenta" title="TEST // DIAGNOSTIC QUIZ" className="mx-auto max-w-3xl">
        <div className="space-y-4 p-6 text-center sm:p-8">
          <ClipboardCheck className="mx-auto h-10 w-10 text-[#FF5FA3]" />
          <h2 className="hud-display text-xl font-bold text-white">
            {tier === 'CUSTOM' && tierShards.length === 0
              ? 'NO CUSTOM SHARDS MOUNTED'
              : scope === 'DUE'
              ? `0 DUE SHARDS IN ${tier}`
              : `NO SHARDS AVAILABLE IN ${tier}`}
          </h2>
          <p className="mx-auto max-w-md text-sm text-[#CBD5E1]">
            {tier === 'CUSTOM' && tierShards.length === 0
              ? 'Create custom vocabulary or formula cards first, or switch decks to launch a Test.'
              : scope === 'DUE'
              ? 'Your due queue is caught up. Study all cards in this deck or choose another tier.'
              : 'Select a deck to generate a mixed active recall test.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {tier === 'CUSTOM' && tierShards.length === 0 && onOpenCreateCustom && (
              <CyberButton variant="primary" className="min-h-[44px]" onClick={onOpenCreateCustom}>
                <Plus className="h-4 w-4" /> CREATE CUSTOM SHARD
              </CyberButton>
            )}
            {scope === 'DUE' && tierShards.length > 0 && onSwitchScopeAll && (
              <CyberButton variant="primary" className="min-h-[44px]" onClick={onSwitchScopeAll}>
                <Sparkles className="h-4 w-4" /> STUDY ALL ({tierShards.length})
              </CyberButton>
            )}
            {onSwitchTier && (
              <CyberButton
                variant="cyan"
                className="min-h-[44px]"
                onClick={() => onSwitchTier('FOUNDATION')}
              >
                SWITCH TO FOUNDATION
              </CyberButton>
            )}
            <CyberButton variant="ghost" className="min-h-[44px]" onClick={onExit}>
              BACK TO DECKS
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
    const missedShards = gradedItems.filter((i) => !i.correct).map((i) => i.question.shard);
    const summaryAccent = pct >= 80 ? 'green' : pct >= 50 ? 'yellow' : 'crimson';

    return (
      <div ref={topRef} className="mx-auto max-w-3xl space-y-4">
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
                      {missedShards.length}
                    </div>
                  </div>
                </div>
              </div>

              <div aria-live="polite" className="flex flex-wrap gap-2.5">
                {missedShards.length > 0 && (
                  <CyberButton
                    variant="primary"
                    className="min-h-[44px]"
                    onClick={() => generateTest(missedShards)}
                  >
                    <RotateCcw className="h-4 w-4" /> RETRY MISSED ({missedShards.length})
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
                  BACK TO DECKS
                </CyberButton>
              </div>
            </div>
          </CyberPanel>
        </motion.div>

        {/* Item-by-Item Breakdown */}
        <div className="space-y-3">
          {gradedItems.map((item, idx) => {
            const q = item.question;
            const userOptionLabel =
              q.type === 'WRITE'
                ? item.userAnswer || '(Blank)'
                : q.options?.find((o) => o.id === item.userAnswer)?.label ?? '(Unanswered)';

            return (
              <CyberPanel
                key={q.id}
                accent={item.correct ? 'green' : 'crimson'}
                title={`Q${String(idx + 1).padStart(2, '0')} // ${q.type.replace('_', '/')}`}
                rightSlot={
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
                }
              >
                <div className="space-y-3 p-4">
                  <div className="font-mono text-base font-bold text-[#FCEE09]">
                    <MathText text={q.promptTitle} className={KATEX_SAFE_WRAPPER} />
                  </div>
                  {q.tfStatement && (
                    <div className={`spatial-subcard rounded-xl px-3 py-2 text-sm text-[#F8FAFC] ${KATEX_SAFE_WRAPPER}`}>
                      <MathText text={q.tfStatement} />
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div
                      className={`rounded-xl border p-3 ${
                        item.correct
                          ? 'border-[#00FF9F]/45 bg-[#00FF9F]/[0.08]'
                          : 'border-[#FF003C]/50 bg-[#FF003C]/[0.10]'
                      }`}
                    >
                      <div className="font-mono text-[10px] text-[#CBD5E1]">YOUR RESPONSE</div>
                      <div className={`mt-1 text-sm text-white ${KATEX_SAFE_WRAPPER}`}>
                        <MathText text={userOptionLabel} />
                      </div>
                    </div>

                    <div className="spatial-subcard rounded-xl border-[#00FF9F]/35 p-3">
                      <div className="font-mono text-[10px] text-[#00FF9F]">CORRECT ANSWER</div>
                      <div className={`mt-1 text-sm text-white ${KATEX_SAFE_WRAPPER}`}>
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

                  {(q.shard.imageId ||
                    q.shard.imageUrl ||
                    (q.shard.sourceContext && q.shard.sourceContext.trim().length > 0)) && (
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                      {q.shard.sourceContext && q.shard.sourceContext.trim().length > 0 && (
                        <div className="min-w-0 flex-1 rounded-lg border-l-2 border-l-[#FF2A85] bg-black/20 px-3 py-2 text-xs text-[#CBD5E1]">
                          <span className="mr-1.5 font-mono text-[10px] uppercase text-[#FF5FA3]">
                            STUDY CONTEXT:
                          </span>
                          <span className="italic">&ldquo;{q.shard.sourceContext}&rdquo;</span>
                        </div>
                      )}
                      {(q.shard.imageId || q.shard.imageUrl) && (
                        <ShardImage
                          imageId={q.shard.imageId}
                          imageUrl={q.shard.imageUrl}
                          alt={q.shard.front}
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
    <div ref={topRef} className="mx-auto max-w-3xl space-y-4">
      {/* Test Config Bar */}
      <CyberPanel
        accent="magenta"
        title="TEST // MIXED ASSESSMENT"
        subtitle={`${tier} • Configure question mix & submit full sheet`}
        rightSlot={
          <span className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 font-mono text-xs tabular-nums text-[#F8FAFC]">
            {answeredCount} / {questions.length} ANSWERED
          </span>
        }
      >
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
          return (
            <CyberPanel
              key={q.id}
              accent="cyan"
              title={`Q${String(idx + 1).padStart(2, '0')} // ${q.type.replace('_', ' / ')}`}
              rightSlot={
                <span className="font-mono text-[11px] text-[#CBD5E1]">{q.shard.tier}</span>
              }
            >
              <div className="space-y-3 p-4 sm:p-5">
                {q.type === 'WRITE' ? (
                  <div className="space-y-3">
                    <div className="text-base font-bold text-white sm:text-lg">
                      <MathText text={q.promptTitle} className={KATEX_SAFE_WRAPPER} />
                    </div>
                    {q.promptSubtext && (
                      <div className="rounded-lg border-l-2 border-[#00F0FF]/60 bg-white/[0.04] px-3 py-2 text-sm text-[#CBD5E1]">
                        <MathText text={q.promptSubtext} className={KATEX_SAFE_WRAPPER} />
                      </div>
                    )}
                    {!q.promptSubtext &&
                      q.shard.sourceContext &&
                      (() => {
                        const maskedCtx = maskWordInExample(q.shard.front, q.shard.sourceContext);
                        if (!maskedCtx) return null;
                        return (
                          <div className="rounded-lg border-l-2 border-[#FF2A85]/60 bg-white/[0.04] px-3 py-2 text-xs italic text-[#CBD5E1]">
                            <MathText text={maskedCtx.masked} className={KATEX_SAFE_WRAPPER} />
                          </div>
                        );
                      })()}
                    {(q.shard.imageId || q.shard.imageUrl) && (
                      <ShardImage
                        imageId={q.shard.imageId}
                        imageUrl={q.shard.imageUrl}
                        alt="Visual recall cue"
                        variant="inline"
                      />
                    )}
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
                        className="min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2.5 text-base text-[#F8FAFC] placeholder-[#CBD5E1]/55 focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] sm:text-sm"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <div className="hud-display text-lg font-extrabold text-[#FCEE09] sm:text-xl">
                        <MathText text={q.promptTitle} className={KATEX_SAFE_WRAPPER} />
                      </div>
                      {q.promptSubtext && (
                        <div className="mt-1 text-xs text-[#CBD5E1]">
                          <MathText text={q.promptSubtext} className={KATEX_SAFE_WRAPPER} />
                        </div>
                      )}
                      {q.type === 'MCQ' &&
                        q.shard.sourceContext &&
                        q.shard.sourceContext.trim().length > 0 && (
                          <p className="mt-2 line-clamp-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs italic text-[#CBD5E1]/90">
                            &ldquo;{q.shard.sourceContext}&rdquo;
                          </p>
                        )}
                    </div>

                    {q.type === 'TRUE_FALSE' && q.tfStatement && (
                      <div className={`spatial-subcard rounded-xl p-3.5 text-sm text-[#F8FAFC] ${KATEX_SAFE_WRAPPER}`}>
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
                            <div className={KATEX_SAFE_WRAPPER}>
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
            BACK TO DECKS
          </CyberButton>
          <CyberButton type="submit" variant="primary" size="lg" className="min-h-[48px]">
            <ClipboardCheck className="h-4 w-4" /> SUBMIT TEST ({answeredCount}/{questions.length})
          </CyberButton>
        </div>
      </form>
    </div>
  );
}
