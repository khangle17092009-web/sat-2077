import { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertOctagon,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Shuffle,
  X,
} from 'lucide-react';
import { useApp } from '../../store/AppContext';
import type { GlitchEntry, Question, RootCauseTag, SatSection } from '../../types/sat';
import { isAnswerCorrect } from '../../lib/scoring';
import { SPRING_UI, TAP_SCALE } from '../../lib/motion';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { CyberButton } from '../../components/ui/CyberButton';
import { BillboardHeader } from '../../components/ui/BillboardHeader';
import { MathText } from '../../components/ui/MathText';
import { ChoiceBreakdown } from '../../components/ui/ChoiceBreakdown';
import { QuickWordTrigger, SelectionShardTrigger } from '../../components/ui/SelectionShardTrigger';
import { shuffleArray } from '../shards/activeRecall/recallUtils';
import { sfx } from '../../lib/sfx';

const ROOT_CAUSE_TAGS: RootCauseTag[] = [
  'MISREAD',
  'VOCAB GAP',
  'FORMULA ERROR',
  'TIME PRESSURE',
  'CARELESS',
  'CONCEPT GAP',
];

export function GlitchLog() {
  const prefersReduced = useReducedMotion();
  const { state, questions, updateGlitchEntry, solveGlitchDrill } = useApp();
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'PATCHED' | 'ALL'>('ACTIVE');
  const [sectionFilter, setSectionFilter] = useState<'ALL' | SatSection>('ALL');
  const [tagFilter, setTagFilter] = useState<'ALL' | RootCauseTag>('ALL');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const [drillMode, setDrillMode] = useState(false);
  const [drillShuffleOn, setDrillShuffleOn] = useState(false);
  const [shuffledDrillIds, setShuffledDrillIds] = useState<string[]>([]);
  const [drillIdx, setDrillIdx] = useState(0);
  const [drillAnswer, setDrillAnswer] = useState('');
  const [drillFeedback, setDrillFeedback] = useState<'NONE' | 'RIGHT' | 'WRONG'>('NONE');
  const [solvedSnapshot, setSolvedSnapshot] = useState<{
    entry: GlitchEntry;
    question: Question;
  } | null>(null);

  const qMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);

  const allEntries = useMemo(
    () =>
      Object.values(state.glitchLog)
        .map((entry) => ({ entry, question: qMap.get(entry.questionId) }))
        .filter((x): x is { entry: GlitchEntry; question: Question } => Boolean(x.question))
        .sort(
          (a, b) =>
            new Date(b.entry.capturedAt).getTime() - new Date(a.entry.capturedAt).getTime()
        ),
    [state.glitchLog, qMap]
  );

  const activeEntries = useMemo(
    () => allEntries.filter((x) => !x.entry.patched),
    [allEntries]
  );
  const patchedCount = allEntries.length - activeEntries.length;

  const orderedDrillEntries = useMemo(() => {
    if (!drillShuffleOn) return activeEntries;
    const byId = new Map(activeEntries.map((x) => [x.entry.questionId, x]));
    const ordered: typeof activeEntries = [];
    const seen = new Set<string>();
    for (const id of shuffledDrillIds) {
      const item = byId.get(id);
      if (item) {
        ordered.push(item);
        seen.add(id);
      }
    }
    for (const item of activeEntries) {
      if (!seen.has(item.entry.questionId)) ordered.push(item);
    }
    return ordered;
  }, [drillShuffleOn, activeEntries, shuffledDrillIds]);

  const filtered = useMemo(
    () =>
      allEntries.filter(({ entry, question }) => {
        if (statusFilter === 'ACTIVE' && entry.patched) return false;
        if (statusFilter === 'PATCHED' && !entry.patched) return false;
        if (sectionFilter !== 'ALL' && question.section !== sectionFilter) return false;
        if (tagFilter !== 'ALL' && entry.rootCause !== tagFilter) return false;
        return true;
      }),
    [allEntries, statusFilter, sectionFilter, tagFilter]
  );

  const safeDrillIdx =
    orderedDrillEntries.length > 0 ? Math.min(drillIdx, orderedDrillEntries.length - 1) : 0;
  const activeDrillTarget =
    drillFeedback === 'RIGHT' && solvedSnapshot
      ? solvedSnapshot
      : orderedDrillEntries[safeDrillIdx];

  const drillQuickWordContext = activeDrillTarget
    ? [activeDrillTarget.question.passage, activeDrillTarget.question.prompt]
        .filter(Boolean)
        .join(' — ')
        .slice(0, 280)
    : undefined;
  const listQuickWordContext = filtered[0]
    ? [filtered[0].question.passage, filtered[0].question.prompt]
        .filter(Boolean)
        .join(' — ')
        .slice(0, 280)
    : undefined;

  const reshuffleDrillEntries = (entries = activeEntries) => {
    setShuffledDrillIds(shuffleArray(entries.map((x) => x.entry.questionId)));
    setDrillIdx(0);
    setDrillAnswer('');
    setDrillFeedback('NONE');
    setSolvedSnapshot(null);
    window.getSelection()?.removeAllRanges();
  };

  const toggleDrillShuffle = () => {
    sfx.click();
    const next = !drillShuffleOn;
    setDrillShuffleOn(next);
    if (next) {
      reshuffleDrillEntries(activeEntries);
    } else {
      setDrillIdx(0);
      setDrillAnswer('');
      setDrillFeedback('NONE');
      setSolvedSnapshot(null);
      window.getSelection()?.removeAllRanges();
    }
  };

  const handleDrillSubmit = (overrideAnswer?: string) => {
    const candidate = overrideAnswer ?? drillAnswer;
    const target = orderedDrillEntries[safeDrillIdx];
    if (!target || !candidate.trim()) return;
    const ok = isAnswerCorrect(target.question, candidate);
    setSolvedSnapshot(ok ? target : null);
    solveGlitchDrill(target.question.id, ok, candidate);
    setDrillFeedback(ok ? 'RIGHT' : 'WRONG');
  };

  if (drillMode) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <div className="font-mono text-xs text-[#FF4D79]">// ICEBREAKER RETRY PROTOCOL</div>
            <h1 className="hud-display mt-1 text-2xl font-extrabold text-white">
              DRILL MISTAKES ({activeEntries.length} ACTIVE)
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <QuickWordTrigger sourceContext={drillQuickWordContext} />
            <CyberButton
              size="md"
              variant={drillShuffleOn ? 'primary' : 'ghost'}
              aria-pressed={drillShuffleOn}
              onClick={toggleDrillShuffle}
            >
              <Shuffle className="h-4 w-4" /> {drillShuffleOn ? 'SHUFFLE: ON' : 'SHUFFLE: OFF'}
            </CyberButton>
            {drillShuffleOn && orderedDrillEntries.length > 1 && (
              <CyberButton
                size="md"
                variant="ghost"
                aria-label="Reshuffle active glitches"
                onClick={() => {
                  sfx.click();
                  reshuffleDrillEntries(activeEntries);
                }}
              >
                <RefreshCw className="h-4 w-4" /> RESHUFFLE
              </CyberButton>
            )}
            <CyberButton
              variant="ghost"
              onClick={() => {
                setDrillMode(false);
                setDrillFeedback('NONE');
                setDrillAnswer('');
                setSolvedSnapshot(null);
                window.getSelection()?.removeAllRanges();
              }}
            >
              <X className="h-4 w-4" /> EXIT DRILL
            </CyberButton>
          </div>
        </div>

        {!activeDrillTarget ? (
          <CyberPanel focusSurface accent="green">
            <div className="p-8 text-center">
              <ShieldCheck className="mx-auto h-10 w-10 text-[#00FF9F]" />
              <h2 className="hud-display mt-3 text-xl font-bold text-[#00FF9F]">
                ALL GLITCHES PATCHED
              </h2>
              <p className="mt-1 text-sm text-[#CBD5E1]">
                Zero active errors remaining in your neural matrix.
              </p>
              <CyberButton className="mt-4" onClick={() => setDrillMode(false)}>
                RETURN TO GLITCH LOG
              </CyberButton>
            </div>
          </CyberPanel>
        ) : (
          <div className="space-y-4">
            <CyberPanel
              focusSurface
              accent="crimson"
              label={`RETRY TARGET • ${activeDrillTarget.question.source}`}
            >
              <div className="space-y-4 p-4 sm:p-6" data-question-id={activeDrillTarget.question.id}>
                {activeDrillTarget.question.passage && (
                  <div
                    data-shard-selectable="true"
                    className="spatial-subcard rounded-xl p-4 text-[15px] leading-[1.7] text-[#F8FAFC] sm:p-5"
                  >
                    <MathText text={activeDrillTarget.question.passage} className="max-w-prose" />
                  </div>
                )}

                <div data-shard-selectable="true">
                  <MathText
                    text={activeDrillTarget.question.prompt}
                    className="max-w-prose text-base font-medium leading-relaxed text-[#F8FAFC]"
                  />
                </div>

                {activeDrillTarget.question.format === 'MCQ' &&
                activeDrillTarget.question.choices ? (
                  <div className="space-y-2.5">
                    {activeDrillTarget.question.choices.map((c) => {
                      const selected = drillAnswer === c.id;
                      const isRevealedRight =
                        drillFeedback !== 'NONE' &&
                        isAnswerCorrect(activeDrillTarget.question, c.id);
                      const isRevealedWrongPick =
                        drillFeedback === 'WRONG' && selected && !isRevealedRight;

                      return (
                        <motion.button
                          key={c.id}
                          type="button"
                          disabled={drillFeedback === 'RIGHT'}
                          whileTap={drillFeedback === 'RIGHT' || prefersReduced ? undefined : TAP_SCALE}
                          transition={SPRING_UI}
                          onClick={() => {
                            const sel = window.getSelection();
                            if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
                            setDrillAnswer(c.id);
                            handleDrillSubmit(c.id);
                          }}
                          className={`touch-manipulation flex min-h-[48px] w-full items-start gap-3 rounded-xl border px-4 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                            isRevealedRight
                              ? 'border-[#00FF9F]/75 bg-[#00FF9F]/15 text-[#F8FAFC]'
                              : isRevealedWrongPick
                              ? 'border-[#FF003C]/75 bg-[#FF003C]/15 text-[#F8FAFC]'
                              : selected
                              ? 'border-[#FCEE09]/75 bg-[#FCEE09]/15 text-[#F8FAFC]'
                              : 'spatial-subcard text-[#F8FAFC] hover:border-[#00F0FF]/55 hover:bg-white/[0.08]'
                          }`}
                        >
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 select-none items-center justify-center rounded-md border border-[#00F0FF]/40 font-mono text-xs font-bold text-[#00F0FF]">
                            {c.id}
                          </span>
                          <div
                            data-shard-selectable="true"
                            className="min-w-0 flex-1 select-text text-sm"
                          >
                            <MathText text={c.text} />
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="spatial-subcard rounded-xl border-[#00F0FF]/35 p-4">
                    <label
                      htmlFor="drill-spr-input"
                      className="hud-label block text-xs font-bold text-[#00F0FF]"
                    >
                      GRID-IN NUMERIC RESPONSE
                    </label>
                    <input
                      id="drill-spr-input"
                      aria-label="Grid-in numeric response"
                      type="text"
                      maxLength={8}
                      disabled={drillFeedback === 'RIGHT'}
                      value={drillAnswer}
                      onChange={(e) => {
                        setDrillAnswer(e.target.value.replace(/[^0-9./-]/g, ''));
                        setDrillFeedback('NONE');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && drillFeedback !== 'RIGHT') handleDrillSubmit();
                      }}
                      placeholder="Enter Grid-in response..."
                      className="mt-2 min-h-[44px] w-full max-w-xs rounded-xl border border-[#FCEE09]/60 bg-[#080A12]/80 px-3.5 py-2.5 font-mono text-lg font-bold text-[#FCEE09] placeholder-[#94A3B8] focus:border-[#FCEE09] focus:outline-none"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  {activeDrillTarget.question.format === 'GRID_IN' &&
                    drillFeedback !== 'RIGHT' && (
                      <CyberButton
                        variant="primary"
                        disabled={!drillAnswer.trim()}
                        onClick={() => handleDrillSubmit()}
                      >
                        PATCH GLITCH
                      </CyberButton>
                    )}

                  {drillFeedback === 'RIGHT' ? (
                    orderedDrillEntries.length > 0 ? (
                      <CyberButton
                        variant="green"
                        onClick={() => {
                          setSolvedSnapshot(null);
                          setDrillAnswer('');
                          setDrillFeedback('NONE');
                          setDrillIdx((i) =>
                            orderedDrillEntries.length > 0 ? i % orderedDrillEntries.length : 0
                          );
                          window.getSelection()?.removeAllRanges();
                        }}
                      >
                        NEXT GLITCH ({orderedDrillEntries.length} REMAINING)
                      </CyberButton>
                    ) : (
                      <CyberButton
                        variant="green"
                        onClick={() => {
                          setSolvedSnapshot(null);
                          setDrillAnswer('');
                          setDrillFeedback('NONE');
                          window.getSelection()?.removeAllRanges();
                        }}
                      >
                        COMPLETE DRILL
                      </CyberButton>
                    )
                  ) : (
                    orderedDrillEntries.length > 1 && (
                      <CyberButton
                        variant="ghost"
                        onClick={() => {
                          setSolvedSnapshot(null);
                          setDrillIdx((i) => (i + 1) % orderedDrillEntries.length);
                          setDrillAnswer('');
                          setDrillFeedback('NONE');
                          window.getSelection()?.removeAllRanges();
                        }}
                      >
                        SKIP TO NEXT
                      </CyberButton>
                    )
                  )}
                </div>

                {drillFeedback === 'WRONG' && (
                  <div className="rounded-xl border border-[#FF003C]/65 bg-[#FF003C]/12 p-3.5 text-xs text-[#FECDD3]">
                    <p className="max-w-prose">
                      Still incorrect. Review your takeaway note:{' '}
                      <strong>{activeDrillTarget.entry.takeawayNote || 'No note yet.'}</strong>
                    </p>
                  </div>
                )}
                {drillFeedback === 'RIGHT' && (
                  <div className="rounded-xl border border-[#00FF9F]/65 bg-[#00FF9F]/12 p-3.5 text-xs text-[#00FF9F]">
                    Patched successfully (+25 XP)!{' '}
                    <div data-shard-selectable="true" className="mt-1">
                      <MathText
                        text={activeDrillTarget.question.explanation}
                        className="max-w-prose text-[#F8FAFC]"
                      />
                    </div>
                  </div>
                )}
              </div>
            </CyberPanel>

            {drillFeedback !== 'NONE' && activeDrillTarget.question.format === 'MCQ' && (
              <div data-shard-selectable="true">
                <ChoiceBreakdown
                  question={activeDrillTarget.question}
                  selectedChoiceId={drillAnswer}
                />
              </div>
            )}
          </div>
        )}
        <SelectionShardTrigger
          defaultContext={drillQuickWordContext}
          resetKey={`${drillMode}:${activeDrillTarget?.entry.questionId ?? ''}`}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <BillboardHeader
        kicker="// DIAGNOSTIC ERROR MATRIX"
        title="GLITCH LOG"
        subtitle="Every mistake from Simulation & Drill Bank is captured automatically. Tag root causes and patch them."
        sticker={activeEntries.length > 0 ? `${activeEntries.length} ACTIVE` : 'CLEAN'}
        rightSlot={
          <>
            <QuickWordTrigger sourceContext={listQuickWordContext} />
            <CyberButton
              variant="crimson"
              disabled={activeEntries.length === 0}
              onClick={() => {
                if (drillShuffleOn) {
                  setShuffledDrillIds(shuffleArray(activeEntries.map((x) => x.entry.questionId)));
                }
                setDrillIdx(0);
                setDrillAnswer('');
                setDrillFeedback('NONE');
                setSolvedSnapshot(null);
                window.getSelection()?.removeAllRanges();
                setDrillMode(true);
              }}
            >
              <Play className="h-4 w-4" />
              DRILL MISTAKES ({activeEntries.length})
            </CyberButton>
          </>
        }
      />

      {/* Telemetry Summary & Filters */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
        <CyberPanel accent="crimson" label="ACTIVE GLITCHES" className="lg:col-span-3">
          <div className="p-4">
            <span className="hud-display text-3xl font-extrabold tabular-nums text-[#FF4D79]">
              {activeEntries.length}
            </span>
          </div>
        </CyberPanel>
        <CyberPanel accent="green" label="PATCHED" className="lg:col-span-3">
          <div className="p-4">
            <span className="hud-display text-3xl font-extrabold tabular-nums text-[#00FF9F]">
              {patchedCount}
            </span>
          </div>
        </CyberPanel>
        <CyberPanel accent="cyan" label="FILTERS" className="sm:col-span-2 lg:col-span-6">
          <div className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-3">
            <select
              aria-label="Filter glitch status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ACTIVE' | 'PATCHED' | 'ALL')}
              className="spatial-subcard min-h-[44px] w-full min-w-0 rounded-xl bg-white/[0.05] px-2.5 py-2 font-mono text-xs text-[#F8FAFC] focus:border-[#00F0FF] focus:outline-none"
            >
              <option value="ACTIVE" className="bg-[#0A0C16] text-[#F8FAFC]">
                ACTIVE
              </option>
              <option value="PATCHED" className="bg-[#0A0C16] text-[#F8FAFC]">
                PATCHED
              </option>
              <option value="ALL" className="bg-[#0A0C16] text-[#F8FAFC]">
                ALL
              </option>
            </select>
            <select
              aria-label="Filter glitch section"
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value as 'ALL' | SatSection)}
              className="spatial-subcard min-h-[44px] w-full min-w-0 rounded-xl bg-white/[0.05] px-2.5 py-2 font-mono text-xs text-[#F8FAFC] focus:border-[#00F0FF] focus:outline-none"
            >
              <option value="ALL" className="bg-[#0A0C16] text-[#F8FAFC]">
                ALL SEC
              </option>
              <option value="RW" className="bg-[#0A0C16] text-[#F8FAFC]">
                RW
              </option>
              <option value="MATH" className="bg-[#0A0C16] text-[#F8FAFC]">
                MATH
              </option>
            </select>
            <select
              aria-label="Filter glitch root cause"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value as 'ALL' | RootCauseTag)}
              className="spatial-subcard min-h-[44px] w-full min-w-0 rounded-xl bg-white/[0.05] px-2.5 py-2 font-mono text-xs text-[#F8FAFC] focus:border-[#00F0FF] focus:outline-none"
            >
              <option value="ALL" className="bg-[#0A0C16] text-[#F8FAFC]">
                ALL TAGS
              </option>
              {ROOT_CAUSE_TAGS.map((t) => (
                <option key={t} value={t} className="bg-[#0A0C16] text-[#F8FAFC]">
                  {t}
                </option>
              ))}
            </select>
          </div>
        </CyberPanel>
      </div>

      {/* Glitch Cards */}
      {filtered.length === 0 ? (
        <CyberPanel accent="green">
          <div className="p-8 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-[#00FF9F]" />
            <p className="mt-2 font-mono text-sm text-[#CBD5E1]">
              {allEntries.length === 0
                ? 'No glitches recorded yet. Wrong answers in Simulation or Drill Bank will appear here.'
                : 'No glitches match the selected filter.'}
            </p>
          </div>
        </CyberPanel>
      ) : (
        <div className="space-y-4">
          {filtered.map(({ entry, question }) => {
            const isExpanded = Boolean(expandedIds[entry.questionId]);
            return (
              <div key={entry.questionId} className="space-y-2.5">
                <CyberPanel
                  accent={entry.patched ? 'green' : 'crimson'}
                  label={`${question.source} • ${question.domain}`}
                  rightSlot={
                    <CyberButton
                      size="md"
                      variant={entry.patched ? 'ghost' : 'green'}
                      onClick={() =>
                        updateGlitchEntry(entry.questionId, { patched: !entry.patched })
                      }
                    >
                      {entry.patched ? (
                        <>
                          <RotateCcw className="h-3.5 w-3.5" /> REOPEN
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="h-3.5 w-3.5" /> MARK PATCHED
                        </>
                      )}
                    </CyberButton>
                  }
                >
                  <div className="space-y-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                      <div className="flex items-center gap-2">
                        <AlertOctagon
                          className={`h-4 w-4 shrink-0 ${
                            entry.patched ? 'text-[#00FF9F]' : 'text-[#FF4D79]'
                          }`}
                        />
                        <span className="text-[#CBD5E1]">CAPTURED:</span>
                        <span className="font-bold text-[#FF6B8B]">{entry.wrongAnswer}</span>
                        <span className="text-[#94A3B8]">→</span>
                        <span className="text-[#CBD5E1]">KEY:</span>
                        <span className="font-bold text-[#FCEE09]">{question.answer}</span>
                      </div>
                      <span className="min-w-0 break-words text-[#CBD5E1]">
                        ATTEMPTS: {entry.attemptsCount} • {entry.sourceContext}
                      </span>
                    </div>

                    {question.passage && (
                      <div
                        data-shard-selectable="true"
                        className="spatial-subcard rounded-xl p-3.5 text-xs text-[#E2E8F0] sm:text-sm"
                      >
                        <MathText text={question.passage} className="max-w-prose" />
                      </div>
                    )}

                    <div data-shard-selectable="true">
                      <MathText
                        text={question.prompt}
                        className="max-w-prose text-sm font-medium leading-relaxed text-[#F8FAFC]"
                      />
                    </div>

                    <div
                      data-shard-selectable="true"
                      className="spatial-subcard rounded-r-xl border-l-2 border-l-[#00F0FF] px-3.5 py-2.5 text-xs text-[#E2E8F0] sm:text-sm"
                    >
                      <MathText text={question.explanation} className="max-w-prose" />
                    </div>

                    {question.format === 'MCQ' && (
                      <div>
                        <motion.button
                          type="button"
                          whileTap={prefersReduced ? undefined : TAP_SCALE}
                          transition={SPRING_UI}
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedIds((prev) => ({
                              ...prev,
                              [entry.questionId]: !prev[entry.questionId],
                            }))
                          }
                          className="spatial-subcard touch-manipulation inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2 font-mono text-xs text-[#00F0FF] transition-colors hover:bg-white/[0.08] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                        >
                          {isExpanded ? (
                            <>
                              <ChevronUp className="h-4 w-4" /> HIDE CHOICE ANALYSIS
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-4 w-4" /> INSPECT CHOICE ANALYSIS
                            </>
                          )}
                        </motion.button>
                      </div>
                    )}

                    {/* Root Cause Tag Selector + Takeaway Note */}
                    <div className="grid grid-cols-1 gap-3 border-t border-white/10 pt-3 md:grid-cols-12">
                      <div className="md:col-span-6 lg:col-span-5">
                        <div className="mb-1.5 font-mono text-[10px] uppercase text-[#00F0FF]">
                          ROOT CAUSE TAG
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {ROOT_CAUSE_TAGS.map((tag) => {
                            const active = entry.rootCause === tag;
                            return (
                              <motion.button
                                key={tag}
                                type="button"
                                whileTap={prefersReduced ? undefined : TAP_SCALE}
                                transition={SPRING_UI}
                                onClick={() => {
                                  sfx.click();
                                  updateGlitchEntry(entry.questionId, { rootCause: tag });
                                }}
                                className={`touch-manipulation min-h-[44px] rounded-xl border px-3 py-1.5 font-mono text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                                  active
                                    ? 'border-[#FCEE09] bg-[#FCEE09]/15 font-bold text-[#FCEE09]'
                                    : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                                }`}
                              >
                                {tag}
                              </motion.button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="md:col-span-6 lg:col-span-7">
                        <label
                          htmlFor={`note-${entry.questionId}`}
                          className="mb-1.5 block font-mono text-[10px] uppercase text-[#00F0FF]"
                        >
                          TAKEAWAY PROTOCOL
                        </label>
                        <input
                          id={`note-${entry.questionId}`}
                          type="text"
                          value={entry.takeawayNote}
                          onChange={(e) =>
                            updateGlitchEntry(entry.questionId, {
                              takeawayNote: e.target.value,
                            })
                          }
                          placeholder="Write why you missed this & how to avoid it next time..."
                          className="spatial-subcard min-h-[44px] w-full rounded-xl bg-white/[0.05] px-3 py-2 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </CyberPanel>

                {question.format === 'MCQ' && isExpanded && (
                  <div data-shard-selectable="true">
                    <ChoiceBreakdown
                      question={question}
                      selectedChoiceId={entry.wrongAnswer}
                      compact
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <SelectionShardTrigger defaultContext={listQuickWordContext} resetKey={`${drillMode}:list`} />
    </div>
  );
}
