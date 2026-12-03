import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Brain,
  CheckCircle2,
  Flame,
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
  buildLearnPrompt,
  deduplicateRecallResults,
  KATEX_SAFE_WRAPPER,
  selectSessionShards,
  type LearnPrompt,
  type RecallModeCommonProps,
} from './recallUtils';

export function LearnMode({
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
  const { state, recordRecallResult } = useApp();
  const prefersReduced = useReducedMotion() ?? false;

  const [roundShards, setRoundShards] = useState<MemoryShard[]>([]);
  const [queue, setQueue] = useState<MemoryShard[]>([]);
  const [masteredIds, setMasteredIds] = useState<Set<string>>(() => new Set());
  const [firstAttemptMap, setFirstAttemptMap] = useState<Record<string, boolean>>({});
  const [stepCount, setStepCount] = useState(0);
  const [prompt, setPrompt] = useState<LearnPrompt | null>(null);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [streak, setStreak] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [xpEarned, setXpEarned] = useState(0);

  const submittedRef = useRef(false);
  const srsSnapshotRef = useRef(state.srsMap);
  srsSnapshotRef.current = state.srsMap;
  const lastSeedMetaRef = useRef<{ key: string; len: number } | null>(null);

  const startRound = useCallback(
    (seedShards?: MemoryShard[]) => {
      const chosen =
        seedShards && seedShards.length > 0
          ? [...seedShards]
          : selectSessionShards(pool, srsSnapshotRef.current, sessionSize);

      submittedRef.current = false;
      setRoundShards(chosen);
      setQueue(chosen);
      setMasteredIds(new Set());
      setFirstAttemptMap({});
      setStepCount(0);
      setSelectedOptionId(null);
      setStreak(0);
      setCompleted(false);
      setXpEarned(0);
      setPrompt(
        chosen[0] ? buildLearnPrompt(chosen[0], tierShards, allShards, false) : null
      );
    },
    [pool, sessionSize, tierShards, allShards]
  );

  useEffect(() => {
    const key = `${tier}::${scope}::${sessionSize}`;
    const prev = lastSeedMetaRef.current;
    const shouldReseed =
      !prev ||
      prev.key !== key ||
      (prev.len === 0 && pool.length > 0) ||
      (tier === 'CUSTOM' && !submittedRef.current && prev.len !== pool.length);

    lastSeedMetaRef.current = { key, len: pool.length };
    if (shouldReseed) {
      startRound();
    }
  }, [tier, scope, sessionSize, pool.length, startRound]);

  const currentShard = queue[0] ?? null;
  const isAnswered = selectedOptionId !== null;
  const isCorrectSelection =
    isAnswered && prompt !== null && selectedOptionId === prompt.correctOptionId;

  const handleSelectOption = useCallback(
    (optionId: string) => {
      if (!currentShard || !prompt || selectedOptionId !== null) return;
      const correct = optionId === prompt.correctOptionId;

      if (correct) {
        sfx.correct();
        setStreak((s) => s + 1);
      } else {
        sfx.error();
        setStreak(0);
      }

      setSelectedOptionId(optionId);
      setFirstAttemptMap((prev) =>
        prev[currentShard.id] !== undefined ? prev : { ...prev, [currentShard.id]: correct }
      );
    },
    [currentShard, prompt, selectedOptionId]
  );

  const handleContinue = useCallback(() => {
    if (!currentShard || !prompt || selectedOptionId === null) return;
    sfx.click();

    const correct = selectedOptionId === prompt.correctOptionId;
    const [, ...rest] = queue;
    const nextStep = stepCount + 1;

    let nextQueue: MemoryShard[];
    const nextMastered = new Set(masteredIds);

    if (correct) {
      nextMastered.add(currentShard.id);
      nextQueue = rest;
    } else {
      const insertAt = Math.min(3, rest.length);
      nextQueue = [...rest.slice(0, insertAt), currentShard, ...rest.slice(insertAt)];
    }

    setMasteredIds(nextMastered);
    setQueue(nextQueue);
    setStepCount(nextStep);
    setSelectedOptionId(null);

    if (nextQueue.length === 0) {
      setPrompt(null);
      setCompleted(true);

      if (!submittedRef.current) {
        submittedRef.current = true;
        const uniqueResults = deduplicateRecallResults(
          Object.entries(firstAttemptMap).map(([shardId, ok]) => ({
            shardId,
            correct: ok,
          }))
        );
        const firstPassCorrect = uniqueResults.filter((r) => r.correct).length;
        const computedXp = firstPassCorrect * 8 + 15;
        setXpEarned(computedXp);
        if (uniqueResults.length > 0) {
          recordRecallResult(uniqueResults, computedXp);
        }
      }
      return;
    }

    const nextCard = nextQueue[0];
    setPrompt(buildLearnPrompt(nextCard, tierShards, allShards, nextStep % 2 === 1));
  }, [
    currentShard,
    prompt,
    selectedOptionId,
    queue,
    stepCount,
    masteredIds,
    firstAttemptMap,
    recordRecallResult,
    tierShards,
    allShards,
  ]);

  useEffect(() => {
    if (completed || !prompt) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (!selectedOptionId && ['1', '2', '3', '4'].includes(e.key)) {
        const idx = Number(e.key) - 1;
        const opt = prompt.options[idx];
        if (opt) {
          e.preventDefault();
          handleSelectOption(opt.id);
        }
      } else if (selectedOptionId && e.key === 'Enter') {
        e.preventDefault();
        handleContinue();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [completed, prompt, selectedOptionId, handleSelectOption, handleContinue]);

  // Empty States
  if (pool.length === 0) {
    return (
      <CyberPanel accent="cyan" title="LEARN // ADAPTIVE MASTERY" className="mx-auto max-w-3xl">
        <div className="space-y-4 p-6 text-center sm:p-8">
          <Brain className="mx-auto h-10 w-10 text-[#00F0FF]" />
          <h2 className="hud-display text-xl font-bold text-white">
            {tier === 'CUSTOM' && tierShards.length === 0
              ? 'NO CUSTOM SHARDS MOUNTED'
              : scope === 'DUE'
              ? `0 DUE SHARDS IN ${tier}`
              : `NO SHARDS AVAILABLE IN ${tier}`}
          </h2>
          <p className="mx-auto max-w-md text-sm text-[#CBD5E1]">
            {tier === 'CUSTOM' && tierShards.length === 0
              ? 'Create custom vocabulary or KaTeX formula shards first, or switch to another SAT deck.'
              : scope === 'DUE'
              ? 'Your SM-2 queue for this deck is caught up. Study all cards in the deck or switch tiers.'
              : 'Select another tier to begin an adaptive Learn session.'}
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

  // Completion Summary
  if (completed) {
    const totalCount = roundShards.length;
    const missedShards = roundShards.filter((s) => firstAttemptMap[s.id] === false);
    const firstPassCorrect = totalCount - missedShards.length;
    const accuracy = totalCount > 0 ? Math.round((firstPassCorrect / totalCount) * 100) : 0;

    return (
      <motion.div
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={prefersReduced ? { duration: 0.1 } : SPRING_BOUNCE}
        className="mx-auto max-w-3xl"
      >
        <CyberPanel accent="green" title="LEARN // ROUND SYNCHRONIZED">
          <div className="space-y-6 p-5 sm:p-8">
            <div className="text-center">
              <CheckCircle2 className="mx-auto h-11 w-11 text-[#00FF9F]" />
              <h2 className="hud-display mt-3 text-2xl font-extrabold text-white">
                MASTERY COMPLETE
              </h2>
              <p className="mt-1 text-sm text-[#CBD5E1]">
                Every shard in this round was answered correctly and synced to SM-2 memory.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="spatial-subcard rounded-xl p-3.5 text-center">
                <div className="font-mono text-[11px] text-[#CBD5E1]">MASTERED</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#00FF9F]">
                  {totalCount} / {totalCount}
                </div>
              </div>
              <div className="spatial-subcard rounded-xl p-3.5 text-center">
                <div className="font-mono text-[11px] text-[#CBD5E1]">1ST-PASS ACC</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#00F0FF]">
                  {accuracy}%
                </div>
              </div>
              <div className="spatial-subcard rounded-xl p-3.5 text-center">
                <div className="font-mono text-[11px] text-[#CBD5E1]">XP GAINED</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#FCEE09]">
                  +{xpEarned}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-3">
              {missedShards.length > 0 && (
                <CyberButton
                  variant="primary"
                  className="min-h-[44px]"
                  onClick={() => startRound(missedShards)}
                >
                  <RotateCcw className="h-4 w-4" /> RETRY MISSED ({missedShards.length})
                </CyberButton>
              )}
              <CyberButton variant="cyan" className="min-h-[44px]" onClick={() => startRound()}>
                <Sparkles className="h-4 w-4" /> NEW ROUND
              </CyberButton>
              <CyberButton variant="ghost" className="min-h-[44px]" onClick={onExit}>
                BACK TO DECKS
              </CyberButton>
            </div>
          </div>
        </CyberPanel>
      </motion.div>
    );
  }

  if (!currentShard || !prompt) return null;

  const progressPct =
    roundShards.length > 0 ? Math.round((masteredIds.size / roundShards.length) * 100) : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <CyberPanel
        accent="cyan"
        title="LEARN // ADAPTIVE RECALL"
        subtitle={`${tier} • Master every shard in-session`}
        rightSlot={
          <div className="flex items-center gap-2 font-mono text-xs">
            {streak > 0 && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-[#FCEE09]/40 bg-[#FCEE09]/10 px-2 py-1 tabular-nums text-[#FCEE09]">
                <Flame className="h-3.5 w-3.5" /> {streak}
              </span>
            )}
            <span className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 tabular-nums text-[#F8FAFC]">
              {masteredIds.size} / {roundShards.length}
            </span>
          </div>
        }
      >
        <div className="space-y-4 p-4 sm:p-5">
          {/* Mastery Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between font-mono text-[11px] text-[#CBD5E1]">
              <span>SESSION MASTERY</span>
              <span className="tabular-nums text-[#00F0FF]">{progressPct}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-[#00F0FF] to-[#00FF9F]"
                initial={false}
                animate={{ width: `${progressPct}%` }}
                transition={prefersReduced ? { duration: 0 } : SPRING_UI}
              />
            </div>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={`${currentShard.id}-${stepCount}`}
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4, transition: { duration: 0.09 } }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
              className="space-y-4"
            >
              {/* Prompt Block */}
              <div className="spatial-subcard rounded-xl p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[#00F0FF]">
                    {prompt.kind === 'CLOZE_MCQ' ? 'CONTEXT CLOZE' : 'DEFINITION & FORMULA'}
                  </span>
                  <span className="rounded-md border border-white/15 px-2 py-0.5 font-mono text-[10px] text-[#CBD5E1]">
                    {currentShard.tier}
                  </span>
                </div>

                {prompt.kind === 'CLOZE_MCQ' ? (
                  <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="text-base font-medium leading-relaxed text-[#F8FAFC] sm:text-lg">
                        <MathText text={prompt.maskedExample ?? ''} className={KATEX_SAFE_WRAPPER} />
                      </div>
                      {prompt.promptSubtitle && (
                        <div className="font-mono text-xs text-[#CBD5E1]">
                          Meaning clue:{' '}
                          <span className="text-[#FCEE09]">
                            <MathText text={prompt.promptSubtitle} className={KATEX_SAFE_WRAPPER} />
                          </span>
                        </div>
                      )}
                    </div>
                    {(currentShard.imageId || currentShard.imageUrl) && (
                      <ShardImage
                        imageId={currentShard.imageId}
                        imageUrl={currentShard.imageUrl}
                        alt="Visual recall cue"
                        variant="inline"
                      />
                    )}
                  </div>
                ) : (
                  <div className="mt-3 space-y-2">
                    <h2 className="hud-display text-2xl font-extrabold text-[#FCEE09] sm:text-3xl">
                      <MathText text={prompt.promptTitle} className={KATEX_SAFE_WRAPPER} />
                    </h2>
                    {prompt.promptSubtitle && (
                      <div className="text-sm text-[#CBD5E1]">
                        <MathText text={prompt.promptSubtitle} className={KATEX_SAFE_WRAPPER} />
                      </div>
                    )}
                    {currentShard.sourceContext && currentShard.sourceContext.trim().length > 0 && (
                      <p className="line-clamp-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs italic text-[#CBD5E1]/90">
                        &ldquo;{currentShard.sourceContext}&rdquo;
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* 4-Choice Grid */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {prompt.options.map((opt, idx) => {
                  const isThisSelected = selectedOptionId === opt.id;
                  const isThisCorrect = opt.id === prompt.correctOptionId;

                  let stateClass =
                    'spatial-subcard hover:border-[#00F0FF]/55 hover:bg-white/[0.08] text-[#F8FAFC]';
                  if (isAnswered) {
                    if (isThisCorrect) {
                      stateClass =
                        'border border-[#00FF9F]/70 bg-[#00FF9F]/[0.12] text-[#F8FAFC]';
                    } else if (isThisSelected) {
                      stateClass =
                        'border border-[#FF003C]/70 bg-[#FF003C]/[0.14] text-[#F8FAFC]';
                    } else {
                      stateClass = 'spatial-subcard opacity-55 text-[#CBD5E1]';
                    }
                  }

                  return (
                    <motion.button
                      key={`${opt.id}-${idx}`}
                      type="button"
                      data-recall-choice="true"
                      disabled={isAnswered}
                      onClick={() => handleSelectOption(opt.id)}
                      whileTap={isAnswered || prefersReduced ? undefined : TAP_SCALE}
                      transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                      className={`touch-manipulation flex min-h-[56px] w-full min-w-0 cursor-pointer items-center gap-3 rounded-xl p-3.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] disabled:cursor-default ${stateClass}`}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/20 bg-white/[0.06] font-mono text-xs font-bold tabular-nums text-[#00F0FF]">
                        {idx + 1}
                      </span>
                      <div className={KATEX_SAFE_WRAPPER}>
                        <MathText text={opt.label} className="text-sm font-medium text-[#F8FAFC]" />
                      </div>
                      {isAnswered && isThisCorrect && (
                        <CheckCircle2 className="ml-auto h-5 w-5 shrink-0 text-[#00FF9F]" />
                      )}
                      {isAnswered && isThisSelected && !isThisCorrect && (
                        <XCircle className="ml-auto h-5 w-5 shrink-0 text-[#FF6B8B]" />
                      )}
                    </motion.button>
                  );
                })}
              </div>

              {/* Immediate Feedback Banner */}
              <div aria-live="polite">
                {isAnswered && (
                  <motion.div
                    initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={prefersReduced ? { duration: 0.08 } : SPRING_UI}
                    className={`rounded-xl border p-4 ${
                      isCorrectSelection
                        ? 'border-[#00FF9F]/55 bg-[#00FF9F]/[0.10]'
                        : 'border-[#FF003C]/60 bg-[#FF003C]/[0.12]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        {isCorrectSelection ? (
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-[#00FF9F]" />
                        ) : (
                          <XCircle className="h-5 w-5 shrink-0 text-[#FF6B8B]" />
                        )}
                        <span
                          className={`font-mono text-xs font-bold uppercase ${
                            isCorrectSelection ? 'text-[#00FF9F]' : 'text-[#FF6B8B]'
                          }`}
                        >
                          {isCorrectSelection
                            ? 'SHARD MASTERED — LOCKED IN'
                            : 'MISSED — RE-QUEUED FOR PRACTICE'}
                        </span>
                      </div>
                      <CyberButton
                        variant={isCorrectSelection ? 'green' : 'primary'}
                        className="min-h-[44px]"
                        onClick={handleContinue}
                      >
                        CONTINUE <ArrowRight className="h-4 w-4" />
                      </CyberButton>
                    </div>

                    <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1 space-y-1.5 text-sm text-[#F8FAFC]">
                        <div>
                          <span className="font-mono text-xs text-[#FCEE09]">{currentShard.front}: </span>
                          <MathText text={currentShard.backMeaning} className={KATEX_SAFE_WRAPPER} />
                        </div>
                        {currentShard.example && (
                          <div className={`rounded-lg bg-black/25 px-3 py-2 text-xs text-[#CBD5E1] ${KATEX_SAFE_WRAPPER}`}>
                            <MathText text={currentShard.example} />
                          </div>
                        )}
                        {currentShard.sourceContext && currentShard.sourceContext.trim().length > 0 && (
                          <div className="rounded-lg border-l-2 border-l-[#FF2A85] bg-black/20 px-3 py-1.5 text-xs text-[#CBD5E1]">
                            <span className="mr-1.5 font-mono text-[10px] uppercase text-[#FF5FA3]">
                              STUDY CONTEXT:
                            </span>
                            <span className="italic">&ldquo;{currentShard.sourceContext}&rdquo;</span>
                          </div>
                        )}
                        {currentShard.synonyms && currentShard.synonyms.trim().length > 0 && (
                          <div className="font-mono text-xs text-[#CBD5E1]">
                            <span className="text-[#00F0FF]">Note / Synonyms: </span>
                            {currentShard.synonyms}
                          </div>
                        )}
                      </div>
                      {(currentShard.imageId || currentShard.imageUrl) && (
                        <ShardImage
                          imageId={currentShard.imageId}
                          imageUrl={currentShard.imageUrl}
                          alt={currentShard.front}
                          variant="inline"
                        />
                      )}
                    </div>
                  </motion.div>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </CyberPanel>
    </div>
  );
}
