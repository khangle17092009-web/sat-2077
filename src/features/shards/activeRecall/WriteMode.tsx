import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  HelpCircle,
  Keyboard,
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
import { SPRING_BOUNCE, SPRING_UI } from '../../../lib/motion';
import { CyberPanel } from '../../../components/ui/CyberPanel';
import { CyberButton } from '../../../components/ui/CyberButton';
import { MathText } from '../../../components/ui/MathText';
import type { StudyTerm } from '../../../types/sat';
import { ShardImage } from '../ShardImage';
import {
  buildWriteHint,
  deduplicateRecallResults,
  getTermDefinitionText,
  gradeWrittenAnswer,
  KATEX_SAFE_WRAPPER,
  maskWordInExample,
  normalizeCompare,
  selectSessionTerms,
  type StudyModeCommonProps,
  type WriteGradeResult,
} from './recallUtils';

interface WriteOutcome {
  term: StudyTerm;
  userAnswer: string;
  grade: WriteGradeResult;
  overridden: boolean;
}

export function WriteMode({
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
  const [currentIndex, setCurrentIndex] = useState(0);
  const [inputValue, setInputValue] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [outcomes, setOutcomes] = useState<Record<string, WriteOutcome>>({});
  const [completed, setCompleted] = useState(false);
  const [xpEarned, setXpEarned] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const submittedRef = useRef(false);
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
      setCurrentIndex(0);
      setInputValue('');
      setShowHint(false);
      setOutcomes({});
      setCompleted(false);
      setXpEarned(0);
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

  const currentTerm = roundTerms[currentIndex] ?? null;
  const liveCurrentTerm = currentTerm
    ? allSetTerms.find((t) => t.id === currentTerm.id) ?? currentTerm
    : null;
  const currentOutcome = currentTerm ? outcomes[currentTerm.id] ?? null : null;

  useEffect(() => {
    if (!completed && currentTerm && !currentOutcome) {
      inputRef.current?.focus();
    }
  }, [completed, currentTerm, currentOutcome]);

  const finishRound = useCallback(
    (finalOutcomes: Record<string, WriteOutcome>) => {
      setCompleted(true);
      if (submittedRef.current) return;
      submittedRef.current = true;

      const uniqueResults = deduplicateRecallResults(
        Object.values(finalOutcomes).map((item) => ({
          termId: item.term.id,
          correct: item.grade.correct || item.overridden,
        }))
      );
      const correctCount = uniqueResults.filter((r) => r.correct).length;
      const computedXp = correctCount * 10 + 15;
      setXpEarned(computedXp);
      if (uniqueResults.length > 0) {
        recordRecallResult(uniqueResults, computedXp);
      }
    },
    [recordRecallResult]
  );

  const handleSubmitAnswer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentTerm || currentOutcome || !inputValue.trim()) return;

    const grade = gradeWrittenAnswer(inputValue, currentTerm);
    if (grade.correct) sfx.correct();
    else sfx.error();

    setOutcomes((prev) => ({
      ...prev,
      [currentTerm.id]: {
        term: currentTerm,
        userAnswer: inputValue.trim(),
        grade,
        overridden: false,
      },
    }));
  };

  const handleDontKnow = () => {
    if (!currentTerm || currentOutcome) return;
    sfx.error();
    setOutcomes((prev) => ({
      ...prev,
      [currentTerm.id]: {
        term: currentTerm,
        userAnswer: '',
        grade: {
          correct: false,
          status: 'WRONG',
          distance: currentTerm.term.length,
          acceptedTarget: currentTerm.term,
        },
        overridden: false,
      },
    }));
  };

  const handleOverrideCorrect = () => {
    if (
      !currentTerm ||
      !currentOutcome ||
      currentOutcome.grade.correct ||
      currentOutcome.overridden
    ) {
      return;
    }
    sfx.correct();
    setOutcomes((prev) => ({
      ...prev,
      [currentTerm.id]: {
        ...currentOutcome,
        overridden: true,
      },
    }));
  };

  const handleNext = useCallback(() => {
    if (!currentOutcome) return;
    sfx.click();
    if (currentIndex + 1 >= roundTerms.length) {
      finishRound(outcomes);
      return;
    }
    setCurrentIndex((i) => i + 1);
    setInputValue('');
    setShowHint(false);
  }, [currentOutcome, currentIndex, roundTerms.length, finishRound, outcomes]);

  useEffect(() => {
    if (completed || !currentOutcome) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLButtonElement
      ) {
        return;
      }
      e.preventDefault();
      handleNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [completed, currentOutcome, handleNext]);

  if (pool.length === 0) {
    const isStarredEmpty = scope === 'STARRED' && allSetTerms.length > 0;
    return (
      <CyberPanel accent="yellow" title="WRITE // ACTIVE PRODUCTION" className="mx-auto max-w-3xl">
        <div className="space-y-4 p-6 text-center sm:p-8">
          <Keyboard className="mx-auto h-10 w-10 text-[#FCEE09]" />
          <h2 className="hud-display text-xl font-bold text-white">
            {isStarredEmpty ? '0 STARRED TERMS IN THIS SET' : 'NO TERMS IN THIS SET YET'}
          </h2>
          <p className="mx-auto max-w-md text-sm text-[#CBD5E1]">
            {isStarredEmpty
              ? `No starred terms in "${studySet.title}". Study all terms in this set or star terms first.`
              : `Add vocabulary or formula terms to "${studySet.title}" to start Write Mode.`}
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

  if (completed) {
    const orderedOutcomes = roundTerms.map((t) => outcomes[t.id]).filter(Boolean);
    const totalCount = orderedOutcomes.length;
    const correctCount = orderedOutcomes.filter(
      (o) => o.grade.correct || o.overridden
    ).length;
    const missedTerms = orderedOutcomes
      .filter((o) => !o.grade.correct && !o.overridden)
      .map((o) => o.term);
    const accuracy = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

    return (
      <motion.div
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={prefersReduced ? { duration: 0.1 } : SPRING_BOUNCE}
        className="mx-auto max-w-3xl space-y-4"
      >
        <CyberPanel accent={accuracy >= 70 ? 'green' : 'yellow'} title="WRITE // ROUND SUMMARY">
          <div className="space-y-6 p-5 sm:p-7">
            <div className="text-center">
              <CheckCircle2 className="mx-auto h-11 w-11 text-[#00FF9F]" />
              <h2 className="hud-display mt-3 text-2xl font-extrabold text-white">
                PRODUCTION ROUND COMPLETE
              </h2>
              <p className="mt-1 text-sm text-[#CBD5E1]">
                Results from &ldquo;{studySet.title}&rdquo; synced to your Recall Telemetry.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
              <div className="spatial-subcard rounded-xl p-3.5 text-center">
                <div className="font-mono text-[11px] text-[#CBD5E1]">SCORE</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#00FF9F]">
                  {correctCount} / {totalCount}
                </div>
              </div>
              <div className="spatial-subcard rounded-xl p-3.5 text-center">
                <div className="font-mono text-[11px] text-[#CBD5E1]">ACCURACY</div>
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

            <div className="max-h-[300px] space-y-2 overflow-y-auto pr-1">
              {orderedOutcomes.map((item) => {
                const ok = item.grade.correct || item.overridden;
                return (
                  <div
                    key={item.term.id}
                    className={`rounded-xl border p-3 ${
                      ok
                        ? 'border-[#00FF9F]/40 bg-[#00FF9F]/[0.07]'
                        : 'border-[#FF003C]/45 bg-[#FF003C]/[0.09]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="min-w-0 break-words [overflow-wrap:anywhere] font-mono text-sm font-bold text-[#FCEE09]">
                          {item.term.term}
                        </span>
                        <button
                          type="button"
                          onClick={() => speakTerm(item.term.term)}
                          aria-label={`Pronounce ${item.term.term}`}
                          className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/[0.05] text-[#00F0FF] transition-colors hover:border-[#00F0FF]/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 font-mono text-xs ${
                          ok ? 'text-[#00FF9F]' : 'text-[#FF6B8B]'
                        }`}
                      >
                        {ok ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {item.overridden
                          ? 'OVERRIDDEN'
                          : item.grade.status === 'NEAR_MATCH'
                          ? 'TYPO ACCEPTED'
                          : ok
                          ? 'CORRECT'
                          : 'MISSED'}
                      </span>
                    </div>
                    <div className="mt-1 break-words [overflow-wrap:anywhere] text-xs text-[#CBD5E1]">
                      <MathText
                        text={getTermDefinitionText(item.term)}
                        className={`${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}
                      />
                      {!ok && item.userAnswer && (
                        <span className="ml-2 break-words [overflow-wrap:anywhere] text-[#FF6B8B]">
                          (Typed: {item.userAnswer})
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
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

  if (!currentTerm || !liveCurrentTerm) return null;

  const isMath = Boolean(currentTerm.isMathFormula);
  const definitionText = getTermDefinitionText(currentTerm);
  const distinctPlainEnglish =
    currentTerm.plainEnglish?.trim() &&
    normalizeCompare(currentTerm.plainEnglish) !== normalizeCompare(definitionText)
      ? currentTerm.plainEnglish.trim()
      : undefined;
  const cloze = !isMath ? maskWordInExample(currentTerm.term, currentTerm.example) : null;
  const maskedSourceContext =
    !isMath && !cloze && currentTerm.sourceContext
      ? maskWordInExample(currentTerm.term, currentTerm.sourceContext)
      : null;
  const hintData = buildWriteHint(currentTerm);
  const progressPct =
    roundTerms.length > 0
      ? Math.round(((currentIndex + (currentOutcome ? 1 : 0)) / roundTerms.length) * 100)
      : 0;

  const isEffectiveCorrect =
    currentOutcome !== null && (currentOutcome.grade.correct || currentOutcome.overridden);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <CyberPanel
        accent="yellow"
        title="WRITE // ACTIVE PRODUCTION"
        subtitle={
          isMath
            ? `${studySet.title} • Identify the formula concept name from its equation`
            : `${studySet.title} • Type the exact term from meaning & context`
        }
        className="[&>header>div>div+div]:whitespace-normal [&>header>div>div+div]:overflow-visible [&>header>div>div+div]:[text-overflow:clip] [&>header>div>div+div]:break-words sm:[&>header>div>div+div]:whitespace-nowrap sm:[&>header>div>div+div]:overflow-hidden sm:[&>header>div>div+div]:text-ellipsis"
        rightSlot={
          <span className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 font-mono text-xs tabular-nums text-[#F8FAFC]">
            {currentIndex + 1} / {roundTerms.length}
          </span>
        }
      >
        <div className="space-y-4 p-4 sm:p-5">
          {/* Progress bar */}
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-[#FCEE09] to-[#00FF9F]"
              initial={false}
              animate={{ width: `${progressPct}%` }}
              transition={prefersReduced ? { duration: 0 } : SPRING_UI}
            />
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={currentTerm.id}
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
              {/* Prompt Card */}
              <div className="spatial-subcard space-y-3 rounded-xl p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[#FCEE09]">
                    {isMath ? 'TYPE FORMULA CONCEPT TITLE' : 'TYPE MATCHING TERM'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => speakTerm(currentTerm.term)}
                      aria-label={
                        currentOutcome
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
                        aria-pressed={Boolean(liveCurrentTerm.starred)}
                        aria-label={
                          liveCurrentTerm.starred ? 'Unstar term' : 'Star term'
                        }
                        onClick={() => onToggleStar(liveCurrentTerm.id)}
                        className={`touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                          liveCurrentTerm.starred
                            ? 'border-[#FCEE09]/60 bg-[#FCEE09]/15 text-[#FCEE09]'
                            : 'border-white/15 bg-white/[0.05] text-[#CBD5E1] hover:border-[#FCEE09]/50 hover:text-[#FCEE09]'
                        }`}
                      >
                        <Star
                          className={`h-4 w-4 ${liveCurrentTerm.starred ? 'fill-current' : ''}`}
                        />
                      </button>
                    )}
                  </div>
                </div>

                {isMath && currentTerm.example ? (
                  <div className="space-y-2">
                    <div
                      className={`rounded-xl border border-white/10 bg-black/30 px-4 py-3 ${KATEX_SAFE_WRAPPER}`}
                    >
                      <MathText text={currentTerm.example} />
                    </div>
                    <p className="break-words [overflow-wrap:anywhere] text-sm font-medium text-[#F8FAFC]">
                      {definitionText}
                    </p>
                    {distinctPlainEnglish && (
                      <p className="break-words [overflow-wrap:anywhere] text-xs text-[#CBD5E1]">
                        <span className="font-mono text-[#00F0FF]">Plain English: </span>
                        {distinctPlainEnglish}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="break-words [overflow-wrap:anywhere] text-lg font-bold text-white sm:text-xl">
                        <MathText
                          text={definitionText}
                          className={`${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}
                        />
                      </div>
                      {distinctPlainEnglish && (
                        <div className="break-words [overflow-wrap:anywhere] text-sm text-[#CBD5E1]">
                          <span className="font-mono text-[11px] uppercase text-[#00F0FF]">
                            Plain English:{' '}
                          </span>
                          <MathText
                            text={distinctPlainEnglish}
                            className={`${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}
                          />
                        </div>
                      )}
                      {cloze && (
                        <div className="rounded-lg border-l-2 border-[#00F0FF]/60 bg-white/[0.04] px-3 py-2 text-sm text-[#CBD5E1]">
                          <MathText text={cloze.masked} className={KATEX_SAFE_WRAPPER} />
                        </div>
                      )}
                      {maskedSourceContext && (
                        <div className="rounded-lg border-l-2 border-[#FF2A85]/60 bg-white/[0.04] px-3 py-2 text-xs italic text-[#CBD5E1]">
                          <MathText
                            text={maskedSourceContext.masked}
                            className={KATEX_SAFE_WRAPPER}
                          />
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
                )}

                {showHint && (
                  <div className="space-y-1.5 rounded-xl border border-[#00F0FF]/35 bg-[#00F0FF]/[0.08] p-3 text-xs">
                    <div className="font-mono text-[#00F0FF]">
                      LETTER MASK:{' '}
                      <span className="font-bold text-white">{hintData.letterMask}</span>
                    </div>
                    {hintData.synonyms && (
                      <div className="break-words [overflow-wrap:anywhere] font-mono text-[#CBD5E1]">
                        <span className="text-[#FCEE09]">SYNONYMS: </span>
                        {hintData.synonyms}
                      </div>
                    )}
                    {!cloze && hintData.maskedExample && (
                      <div className="text-[#CBD5E1]">
                        <MathText
                          text={hintData.maskedExample}
                          className={KATEX_SAFE_WRAPPER}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Input Form or Feedback */}
              {!currentOutcome ? (
                <form onSubmit={handleSubmitAnswer} className="space-y-3">
                  <div>
                    <label
                      htmlFor="write-recall-input"
                      className="mb-1.5 block font-mono text-xs text-[#CBD5E1]"
                    >
                      {isMath ? 'CONCEPT TITLE (NO LATEX NEEDED)' : 'YOUR ANSWER'}
                    </label>
                    <input
                      ref={inputRef}
                      id="write-recall-input"
                      type="text"
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      value={inputValue}
                      onChange={(e) => setInputValue(e.target.value)}
                      placeholder={
                        isMath
                          ? 'e.g. Quadratic Formula, Discriminant...'
                          : 'Type the term and press Enter...'
                      }
                      className="min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2.5 text-base text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#FCEE09] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] sm:text-sm"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <CyberButton
                      type="submit"
                      variant="primary"
                      disabled={!inputValue.trim()}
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
                      onClick={handleDontKnow}
                    >
                      <HelpCircle className="h-4 w-4" /> DON&apos;T KNOW
                    </CyberButton>
                  </div>
                </form>
              ) : (
                <div aria-live="polite" className="space-y-3">
                  <div
                    className={`rounded-xl border p-4 ${
                      isEffectiveCorrect
                        ? 'border-[#00FF9F]/60 bg-[#00FF9F]/[0.10]'
                        : 'border-[#FF003C]/65 bg-[#FF003C]/[0.12]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {isEffectiveCorrect ? (
                          <CheckCircle2 className="h-5 w-5 text-[#00FF9F]" />
                        ) : (
                          <XCircle className="h-5 w-5 text-[#FF6B8B]" />
                        )}
                        <span
                          className={`font-mono text-xs font-bold uppercase ${
                            isEffectiveCorrect ? 'text-[#00FF9F]' : 'text-[#FF6B8B]'
                          }`}
                        >
                          {currentOutcome.overridden
                            ? 'OVERRIDE: MARKED CORRECT'
                            : currentOutcome.grade.status === 'NEAR_MATCH'
                            ? 'ACCEPTED (CLOSE SPELLING MATCH)'
                            : currentOutcome.grade.correct
                            ? 'EXACT MATCH'
                            : 'INCORRECT'}
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="spatial-subcard min-w-0 rounded-lg px-3 py-2">
                        <div className="font-mono text-[10px] text-[#CBD5E1]">YOUR INPUT</div>
                        <div className="mt-0.5 break-words [overflow-wrap:anywhere] font-mono text-sm text-white">
                          {currentOutcome.userAnswer || '(Skipped)'}
                        </div>
                      </div>
                      <div className="spatial-subcard min-w-0 rounded-lg px-3 py-2">
                        <div className="font-mono text-[10px] text-[#00FF9F]">EXPECTED TERM</div>
                        <div className="mt-0.5 break-words [overflow-wrap:anywhere] font-mono text-sm font-bold text-[#FCEE09]">
                          {currentTerm.term}
                        </div>
                      </div>
                    </div>

                    {currentTerm.example && !isMath && (
                      <div
                        className={`mt-3 rounded-lg bg-black/25 px-3 py-2 text-xs text-[#CBD5E1] ${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}
                      >
                        <MathText text={currentTerm.example} />
                      </div>
                    )}

                    {currentTerm.sourceContext && currentTerm.sourceContext.trim().length > 0 && (
                      <div className="mt-2.5 break-words [overflow-wrap:anywhere] rounded-lg border-l-2 border-l-[#FF2A85] bg-black/20 px-3 py-2 text-xs text-[#CBD5E1]">
                        <span className="mr-1.5 font-mono text-[10px] uppercase text-[#FF5FA3]">
                          STUDY CONTEXT:
                        </span>
                        <span className="italic">&ldquo;{currentTerm.sourceContext}&rdquo;</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <CyberButton variant="cyan" className="min-h-[44px]" onClick={handleNext}>
                      {currentIndex + 1 >= roundTerms.length ? 'VIEW SUMMARY' : 'NEXT TERM'}{' '}
                      <ArrowRight className="h-4 w-4" />
                    </CyberButton>
                    {!isEffectiveCorrect && (
                      <CyberButton
                        variant="ghost"
                        className="min-h-[44px]"
                        onClick={handleOverrideCorrect}
                      >
                        <CheckCircle2 className="h-4 w-4 text-[#00FF9F]" /> OVERRIDE: MARK CORRECT
                      </CyberButton>
                    )}
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </CyberPanel>
    </div>
  );
}
