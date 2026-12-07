import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Brain,
  CheckCircle2,
  Eye,
  Flame,
  HelpCircle,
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
  buildLearnPrompt,
  buildWriteHint,
  deduplicateRecallResults,
  getTermDefinitionText,
  gradeWrittenAnswer,
  KATEX_SAFE_WRAPPER,
  normalizeCompare,
  selectSessionTerms,
  type LearnPrompt,
  type StudyModeCommonProps,
  type WriteGradeResult,
} from './recallUtils';

interface InlineWriteOutcome {
  userAnswer: string;
  grade: WriteGradeResult;
}

export function LearnMode({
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
  const { state, recordRecallResult } = useApp();
  const prefersReduced = useReducedMotion() ?? false;

  const [roundTerms, setRoundTerms] = useState<StudyTerm[]>([]);
  const [queue, setQueue] = useState<StudyTerm[]>([]);
  const [masteredIds, setMasteredIds] = useState<Set<string>>(() => new Set());
  const [firstAttemptMap, setFirstAttemptMap] = useState<Record<string, boolean>>({});
  const [stepCount, setStepCount] = useState(0);
  const [prompt, setPrompt] = useState<LearnPrompt | null>(null);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [writeInput, setWriteInput] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [writeOutcome, setWriteOutcome] = useState<InlineWriteOutcome | null>(null);
  const [streak, setStreak] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [xpEarned, setXpEarned] = useState(0);

  const submittedRef = useRef(false);
  const writeInputRef = useRef<HTMLInputElement>(null);
  const srsSnapshotRef = useRef(state.srsMap);
  srsSnapshotRef.current = state.srsMap;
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

  const startRound = useCallback(
    (seedTerms?: StudyTerm[]) => {
      const chosen =
        seedTerms && seedTerms.length > 0
          ? [...seedTerms]
          : selectSessionTerms(pool, srsSnapshotRef.current, sessionSize);

      submittedRef.current = false;
      setRoundTerms(chosen);
      setQueue(chosen);
      setMasteredIds(new Set());
      setFirstAttemptMap({});
      setStepCount(0);
      setSelectedOptionId(null);
      setWriteInput('');
      setShowHint(false);
      setWriteOutcome(null);
      setStreak(0);
      setCompleted(false);
      setXpEarned(0);
      setPrompt(chosen[0] ? buildLearnPrompt(chosen[0], pool, false) : null);
    },
    [pool, sessionSize]
  );

  useEffect(() => {
    const key = `${studySet.id}::${scope}::${sessionSize}`;
    const prev = lastSeedMetaRef.current;
    const shouldReseed =
      !prev ||
      prev.key !== key ||
      (prev.len === 0 && pool.length > 0) ||
      (!submittedRef.current && prev.len !== pool.length);

    lastSeedMetaRef.current = { key, len: pool.length };
    if (shouldReseed) {
      startRound();
    }
  }, [studySet.id, scope, sessionSize, pool.length, startRound]);

  const currentTerm = queue[0] ?? null;
  const liveCurrentTerm = currentTerm
    ? allSetTerms.find((t) => t.id === currentTerm.id) ?? currentTerm
    : null;
  const isAnswered =
    prompt?.kind === 'WRITE' ? writeOutcome !== null : selectedOptionId !== null;
  const isCorrectSelection =
    isAnswered &&
    prompt !== null &&
    (prompt.kind === 'WRITE'
      ? Boolean(writeOutcome?.grade.correct)
      : selectedOptionId === prompt.correctOptionId);

  useEffect(() => {
    if (!completed && prompt?.kind === 'WRITE' && !writeOutcome) {
      writeInputRef.current?.focus();
    }
  }, [completed, prompt?.kind, writeOutcome, stepCount]);

  const handleSelectOption = useCallback(
    (optionId: string) => {
      if (!currentTerm || !prompt || prompt.kind === 'WRITE' || selectedOptionId !== null) return;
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
        prev[currentTerm.id] !== undefined ? prev : { ...prev, [currentTerm.id]: correct }
      );
    },
    [currentTerm, prompt, selectedOptionId]
  );

  const handleSubmitWrite = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!currentTerm || !prompt || prompt.kind !== 'WRITE' || writeOutcome || !writeInput.trim()) {
        return;
      }
      const grade = gradeWrittenAnswer(writeInput, currentTerm);
      if (grade.correct) {
        sfx.correct();
        setStreak((s) => s + 1);
      } else {
        sfx.error();
        setStreak(0);
      }
      setWriteOutcome({ userAnswer: writeInput.trim(), grade });
      setFirstAttemptMap((prev) =>
        prev[currentTerm.id] !== undefined ? prev : { ...prev, [currentTerm.id]: grade.correct }
      );
    },
    [currentTerm, prompt, writeOutcome, writeInput]
  );

  const handleWriteDontKnow = useCallback(() => {
    if (!currentTerm || !prompt || prompt.kind !== 'WRITE' || writeOutcome) return;
    sfx.error();
    setStreak(0);
    setWriteOutcome({
      userAnswer: '',
      grade: {
        correct: false,
        status: 'WRONG',
        distance: currentTerm.term.length,
        acceptedTarget: currentTerm.term,
      },
    });
    setFirstAttemptMap((prev) =>
      prev[currentTerm.id] !== undefined ? prev : { ...prev, [currentTerm.id]: false }
    );
  }, [currentTerm, prompt, writeOutcome]);

  const handleContinue = useCallback(() => {
    if (!currentTerm || !prompt || !isAnswered) return;
    sfx.click();

    const correct = isCorrectSelection;
    const [, ...rest] = queue;
    const nextStep = stepCount + 1;

    let nextQueue: StudyTerm[];
    const nextMastered = new Set(masteredIds);

    if (correct) {
      nextMastered.add(currentTerm.id);
      nextQueue = rest;
    } else {
      const insertAt = Math.min(3, rest.length);
      nextQueue = [...rest.slice(0, insertAt), currentTerm, ...rest.slice(insertAt)];
    }

    setMasteredIds(nextMastered);
    setQueue(nextQueue);
    setStepCount(nextStep);
    setSelectedOptionId(null);
    setWriteInput('');
    setShowHint(false);
    setWriteOutcome(null);

    if (nextQueue.length === 0) {
      setPrompt(null);
      setCompleted(true);

      if (!submittedRef.current) {
        submittedRef.current = true;
        const uniqueResults = deduplicateRecallResults(
          Object.entries(firstAttemptMap).map(([termId, ok]) => ({
            termId,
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

    const nextTerm = nextQueue[0];
    setPrompt(buildLearnPrompt(nextTerm, pool, nextStep % 2 === 1));
  }, [
    currentTerm,
    prompt,
    isAnswered,
    isCorrectSelection,
    queue,
    stepCount,
    masteredIds,
    firstAttemptMap,
    recordRecallResult,
    pool,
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
      if (prompt.kind !== 'WRITE' && !isAnswered) {
        const idx = Number(e.key) - 1;
        if (Number.isInteger(idx) && idx >= 0 && idx < prompt.options.length) {
          const opt = prompt.options[idx];
          if (opt) {
            e.preventDefault();
            handleSelectOption(opt.id);
          }
        }
      } else if (isAnswered && e.key === 'Enter') {
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        handleContinue();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [completed, prompt, isAnswered, handleSelectOption, handleContinue]);

  // Empty States
  if (pool.length === 0) {
    const isStarredEmpty = scope === 'STARRED' && allSetTerms.length > 0;
    return (
      <CyberPanel accent="cyan" title="LEARN // ADAPTIVE MASTERY" className="mx-auto max-w-3xl">
        <div className="space-y-4 p-6 text-center sm:p-8">
          <Brain className="mx-auto h-10 w-10 text-[#00F0FF]" />
          <h2 className="hud-display text-xl font-bold text-white">
            {isStarredEmpty ? '0 STARRED TERMS IN THIS SET' : 'NO TERMS IN THIS SET YET'}
          </h2>
          <p className="mx-auto max-w-md text-sm text-[#CBD5E1]">
            {isStarredEmpty
              ? `No terms are starred in "${studySet.title}". Study all terms in this set or star terms first.`
              : `Add vocabulary or formula terms to "${studySet.title}" to start an adaptive Learn session.`}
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

  // Completion Summary
  if (completed) {
    const totalCount = roundTerms.length;
    const missedTerms = roundTerms.filter((t) => firstAttemptMap[t.id] === false);
    const firstPassCorrect = totalCount - missedTerms.length;
    const accuracy = totalCount > 0 ? Math.round((firstPassCorrect / totalCount) * 100) : 0;

    return (
      <motion.div
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={prefersReduced ? { duration: 0.1 } : SPRING_BOUNCE}
        className="mx-auto max-w-3xl"
      >
        <CyberPanel accent="green" title="LEARN // ROUND COMPLETE">
          <div className="space-y-6 p-5 sm:p-8">
            <div className="text-center">
              <CheckCircle2 className="mx-auto h-11 w-11 text-[#00FF9F]" />
              <h2 className="hud-display mt-3 text-2xl font-extrabold text-white">
                MASTERY COMPLETE
              </h2>
              <p className="mt-1 text-sm text-[#CBD5E1]">
                Every term in this round from &ldquo;{studySet.title}&rdquo; was answered correctly and synced to Recall Telemetry.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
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
              {missedTerms.length > 0 && (
                <CyberButton
                  variant="primary"
                  className="min-h-[44px]"
                  onClick={() => startRound(missedTerms)}
                >
                  <RotateCcw className="h-4 w-4" /> RETRY MISSED ({missedTerms.length})
                </CyberButton>
              )}
              <CyberButton variant="cyan" className="min-h-[44px]" onClick={() => startRound()}>
                <Sparkles className="h-4 w-4" /> NEW ROUND
              </CyberButton>
              <CyberButton variant="ghost" className="min-h-[44px]" onClick={onExit}>
                <ArrowLeft className="h-4 w-4" /> BACK TO STUDY SET
              </CyberButton>
            </div>
          </div>
        </CyberPanel>
      </motion.div>
    );
  }

  if (!currentTerm || !prompt) return null;

  const progressPct =
    roundTerms.length > 0 ? Math.round((masteredIds.size / roundTerms.length) * 100) : 0;
  const definitionText = getTermDefinitionText(currentTerm);
  const distinctPlainEnglish =
    currentTerm.plainEnglish?.trim() &&
    normalizeCompare(currentTerm.plainEnglish) !== normalizeCompare(definitionText)
      ? currentTerm.plainEnglish.trim()
      : undefined;
  const writeHintData = prompt.kind === 'WRITE' ? buildWriteHint(currentTerm) : null;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <CyberPanel
        accent="cyan"
        title="LEARN // ADAPTIVE RECALL"
        subtitle={`${studySet.title} • Master every term in-session`}
        className="[&>header>div>div+div]:whitespace-normal [&>header>div>div+div]:overflow-visible [&>header>div>div+div]:[text-overflow:clip] [&>header>div>div+div]:break-words sm:[&>header>div>div+div]:whitespace-nowrap sm:[&>header>div>div+div]:overflow-hidden sm:[&>header>div>div+div]:text-ellipsis"
        rightSlot={
          <div className="flex items-center gap-2 font-mono text-xs">
            {streak > 0 && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-[#FCEE09]/40 bg-[#FCEE09]/10 px-2 py-1 tabular-nums text-[#FCEE09]">
                <Flame className="h-3.5 w-3.5" /> {streak}
              </span>
            )}
            <span className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 tabular-nums text-[#F8FAFC]">
              {masteredIds.size} / {roundTerms.length}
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
              key={`${currentTerm.id}-${stepCount}`}
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={
                prefersReduced
                  ? { opacity: 0 }
                  : { opacity: 0, y: -4, transition: { duration: 0.09 } }
              }
              transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
              className="space-y-4"
            >
              {/* Prompt Block */}
              <div className="spatial-subcard rounded-xl p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[#00F0FF]">
                    {prompt.kind === 'CLOZE_MCQ'
                      ? 'CONTEXT CLOZE'
                      : prompt.kind === 'WRITE'
                      ? currentTerm.isMathFormula
                        ? 'WRITE FORMULA CONCEPT'
                        : 'WRITE TERM'
                      : 'DEFINITION & FORMULA'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => speakTerm(currentTerm.term)}
                      aria-label={
                        prompt.kind !== 'WRITE' || isAnswered
                          ? `Pronounce ${currentTerm.term}`
                          : 'Pronounce target term'
                      }
                      className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/[0.05] text-[#00F0FF] transition-colors hover:border-[#00F0FF]/60 hover:bg-[#00F0FF]/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                    {onToggleStar && (
                      <button
                        type="button"
                        aria-pressed={Boolean(liveCurrentTerm?.starred)}
                        aria-label={
                          liveCurrentTerm?.starred
                            ? `Unstar ${currentTerm.term}`
                            : `Star ${currentTerm.term}`
                        }
                        onClick={() => onToggleStar(currentTerm.id)}
                        className={`touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                          liveCurrentTerm?.starred
                            ? 'border-[#FCEE09]/60 bg-[#FCEE09]/15 text-[#FCEE09]'
                            : 'border-white/15 bg-white/[0.05] text-[#CBD5E1] hover:border-[#FCEE09]/50 hover:text-[#FCEE09]'
                        }`}
                      >
                        <Star
                          className={`h-4 w-4 ${liveCurrentTerm?.starred ? 'fill-current' : ''}`}
                        />
                      </button>
                    )}
                  </div>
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
                    {(currentTerm.imageId || currentTerm.imageUrl) && (
                      <ShardImage
                        imageId={currentTerm.imageId}
                        imageUrl={currentTerm.imageUrl}
                        alt="Visual recall cue"
                        variant="inline"
                      />
                    )}
                  </div>
                ) : prompt.kind === 'WRITE' ? (
                  <div className="mt-3 space-y-3">
                    {prompt.formulaDisplay && (
                      <div
                        className={`rounded-xl border border-white/10 bg-black/30 px-4 py-3 ${KATEX_SAFE_WRAPPER}`}
                      >
                        <MathText text={prompt.formulaDisplay} />
                      </div>
                    )}
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="break-words [overflow-wrap:anywhere] text-lg font-bold text-white sm:text-xl">
                          <MathText
                            text={prompt.promptTitle}
                            className={`${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}
                          />
                        </div>
                        {prompt.promptSubtitle && (
                          <div className="break-words [overflow-wrap:anywhere] text-sm text-[#CBD5E1]">
                            <span className="font-mono text-[11px] uppercase text-[#00F0FF]">
                              Plain English:{' '}
                            </span>
                            <MathText
                              text={prompt.promptSubtitle}
                              className={`${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}
                            />
                          </div>
                        )}
                        {prompt.maskedExample && (
                          <div className="rounded-lg border-l-2 border-[#00F0FF]/60 bg-white/[0.04] px-3 py-2 text-sm text-[#CBD5E1]">
                            <MathText text={prompt.maskedExample} className={KATEX_SAFE_WRAPPER} />
                          </div>
                        )}
                      </div>
                      {(currentTerm.imageId || currentTerm.imageUrl) && (
                        <ShardImage
                          imageId={currentTerm.imageId}
                          imageUrl={currentTerm.imageUrl}
                          alt="Visual recall cue"
                          variant="inline"
                        />
                      )}
                    </div>

                    {showHint && writeHintData && (
                      <div className="space-y-1.5 rounded-xl border border-[#00F0FF]/35 bg-[#00F0FF]/[0.08] p-3 text-xs">
                        <div className="font-mono text-[#00F0FF]">
                          LETTER MASK:{' '}
                          <span className="font-bold text-white">{writeHintData.letterMask}</span>
                        </div>
                        {writeHintData.synonyms && (
                          <div className="break-words [overflow-wrap:anywhere] font-mono text-[#CBD5E1]">
                            <span className="text-[#FCEE09]">SYNONYMS: </span>
                            {writeHintData.synonyms}
                          </div>
                        )}
                        {!prompt.maskedExample && writeHintData.maskedExample && (
                          <div className="text-[#CBD5E1]">
                            <MathText
                              text={writeHintData.maskedExample}
                              className={KATEX_SAFE_WRAPPER}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-3 space-y-2">
                    <h2 className="hud-display break-words [overflow-wrap:anywhere] text-2xl font-extrabold text-[#FCEE09] sm:text-3xl">
                      <MathText
                        text={prompt.promptTitle}
                        className={`${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}
                      />
                    </h2>
                    {prompt.promptSubtitle && (
                      <div className="break-words [overflow-wrap:anywhere] text-sm text-[#CBD5E1]">
                        <MathText
                          text={prompt.promptSubtitle}
                          className={`${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}
                        />
                      </div>
                    )}
                    {currentTerm.sourceContext && currentTerm.sourceContext.trim().length > 0 && (
                      <p className="line-clamp-2 break-words [overflow-wrap:anywhere] rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs italic text-[#CBD5E1]/90">
                        &ldquo;{currentTerm.sourceContext}&rdquo;
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Response Area: Inline Write Fallback OR Dynamic 2-4 Choice Grid */}
              {prompt.kind === 'WRITE' ? (
                !writeOutcome ? (
                  <form onSubmit={handleSubmitWrite} className="space-y-3">
                    <div>
                      <label
                        htmlFor="learn-write-input"
                        className="mb-1.5 block font-mono text-xs text-[#CBD5E1]"
                      >
                        {currentTerm.isMathFormula
                          ? 'CONCEPT TITLE (NO LATEX NEEDED)'
                          : 'TYPE MATCHING TERM'}
                      </label>
                      <input
                        ref={writeInputRef}
                        id="learn-write-input"
                        type="text"
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        value={writeInput}
                        onChange={(e) => setWriteInput(e.target.value)}
                        placeholder={
                          currentTerm.isMathFormula
                            ? 'Type the concept title and press Enter...'
                            : 'Type the term and press Enter...'
                        }
                        className="min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2.5 text-base text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] sm:text-sm"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <CyberButton
                        type="submit"
                        variant="primary"
                        disabled={!writeInput.trim()}
                        className="min-h-[44px]"
                      >
                        CHECK ANSWER
                      </CyberButton>
                      <CyberButton
                        type="button"
                        variant="cyan"
                        className="min-h-[44px]"
                        onClick={() => setShowHint((h) => !h)}
                      >
                        <Eye className="h-4 w-4" /> {showHint ? 'HIDE HINT' : 'SHOW HINT'}
                      </CyberButton>
                      <CyberButton
                        type="button"
                        variant="ghost"
                        className="min-h-[44px]"
                        onClick={handleWriteDontKnow}
                      >
                        <HelpCircle className="h-4 w-4" /> DON&apos;T KNOW
                      </CyberButton>
                    </div>
                  </form>
                ) : null
              ) : (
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
                        <div className={`${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}>
                          <MathText
                            text={opt.label}
                            className="break-words [overflow-wrap:anywhere] text-sm font-medium text-[#F8FAFC]"
                          />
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
              )}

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
                            ? writeOutcome?.grade.status === 'NEAR_MATCH'
                              ? 'TERM MASTERED (CLOSE SPELLING)'
                              : 'TERM MASTERED — LOCKED IN'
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

                    {writeOutcome && !isCorrectSelection && (
                      <div className="mt-2.5 font-mono text-xs text-[#CBD5E1]">
                        Your input:{' '}
                        <span className="text-[#FF6B8B]">
                          {writeOutcome.userAnswer || '(Skipped)'}
                        </span>
                      </div>
                    )}

                    <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1 space-y-1.5 text-sm text-[#F8FAFC]">
                        <div className="break-words [overflow-wrap:anywhere]">
                          <span className="font-mono text-xs font-bold text-[#FCEE09]">
                            {currentTerm.term}:{' '}
                          </span>
                          <MathText
                            text={definitionText}
                            className={`${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}
                          />
                        </div>
                        {distinctPlainEnglish && (
                          <div className="break-words [overflow-wrap:anywhere] text-xs text-[#CBD5E1]">
                            <span className="font-mono text-[#00F0FF]">Plain English: </span>
                            {distinctPlainEnglish}
                          </div>
                        )}
                        {currentTerm.example && (
                          <div
                            className={`rounded-lg bg-black/25 px-3 py-2 text-xs text-[#CBD5E1] ${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}
                          >
                            <MathText text={currentTerm.example} />
                          </div>
                        )}
                        {currentTerm.sourceContext &&
                          currentTerm.sourceContext.trim().length > 0 && (
                            <div className="break-words [overflow-wrap:anywhere] rounded-lg border-l-2 border-l-[#FF2A85] bg-black/20 px-3 py-1.5 text-xs text-[#CBD5E1]">
                              <span className="mr-1.5 font-mono text-[10px] uppercase text-[#FF5FA3]">
                                STUDY CONTEXT:
                              </span>
                              <span className="italic">&ldquo;{currentTerm.sourceContext}&rdquo;</span>
                            </div>
                          )}
                        {currentTerm.synonyms && currentTerm.synonyms.trim().length > 0 && (
                          <div className="break-words [overflow-wrap:anywhere] font-mono text-xs text-[#CBD5E1]">
                            <span className="text-[#00F0FF]">Synonyms: </span>
                            {currentTerm.synonyms}
                          </div>
                        )}
                      </div>
                      {(currentTerm.imageId || currentTerm.imageUrl) && (
                        <ShardImage
                          imageId={currentTerm.imageId}
                          imageUrl={currentTerm.imageUrl}
                          alt={currentTerm.term}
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
