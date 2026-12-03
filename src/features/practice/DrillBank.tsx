import { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  BookOpen,
  Calculator,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  HelpCircle,
  RefreshCw,
  Search,
  Shuffle,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../store/AppContext';
import { ALL_DOMAINS, isAnswerCorrect } from '../../lib/scoring';
import { SPRING_UI, TAP_SCALE } from '../../lib/motion';
import type { Difficulty, SatDomain, SatSection } from '../../types/sat';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { CyberButton } from '../../components/ui/CyberButton';
import { BillboardHeader } from '../../components/ui/BillboardHeader';
import { MathText } from '../../components/ui/MathText';
import { ChoiceBreakdown } from '../../components/ui/ChoiceBreakdown';
import { QuickWordTrigger, SelectionShardTrigger } from '../../components/ui/SelectionShardTrigger';
import { shuffleArray } from '../shards/activeRecall/recallUtils';
import { DesmosDrawer } from '../exam/DesmosDrawer';
import { ReferenceSheetModal } from '../exam/ReferenceSheetModal';
import { sfx } from '../../lib/sfx';

export function DrillBank() {
  const prefersReduced = useReducedMotion();
  const { questions, state, recordPracticeAttempt, toggleQuestionFlag } = useApp();

  const [section, setSection] = useState<'ALL' | SatSection>('ALL');
  const [domain, setDomain] = useState<'ALL' | SatDomain>('ALL');
  const [difficulty, setDifficulty] = useState<'ALL' | Difficulty>('ALL');
  const [status, setStatus] = useState<'ALL' | 'UNSEEN' | 'WRONG' | 'FLAGGED'>('ALL');
  const [search, setSearch] = useState('');

  const [idx, setIdx] = useState(0);
  const [shuffleOn, setShuffleOn] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [draftAnswer, setDraftAnswer] = useState('');
  const [checked, setChecked] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [eliminated, setEliminated] = useState<string[]>([]);
  const [desmosOpen, setDesmosOpen] = useState(false);
  const [refOpen, setRefOpen] = useState(false);

  const orderedQuestions = useMemo(
    () => (shuffleOn ? shuffleArray(questions) : questions),
    [questions, shuffleOn, shuffleSeed]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orderedQuestions.filter((item) => {
      if (section !== 'ALL' && item.section !== section) return false;
      if (domain !== 'ALL' && item.domain !== domain) return false;
      if (difficulty !== 'ALL' && item.difficulty !== difficulty) return false;
      const rec = state.practiceHistory[item.id];
      if (status === 'UNSEEN' && rec?.seenAt) return false;
      if (status === 'WRONG' && rec?.answeredCorrectly !== false) return false;
      if (status === 'FLAGGED' && !rec?.flagged) return false;
      if (q) {
        const hay = `${item.prompt} ${item.passage ?? ''} ${item.source} ${item.domain}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orderedQuestions, section, domain, difficulty, status, search, state.practiceHistory]);

  const safeIdx = Math.min(idx, Math.max(0, filtered.length - 1));
  const activeQ = filtered[safeIdx];
  const quickWordContext = activeQ
    ? [activeQ.passage, activeQ.prompt].filter(Boolean).join(' — ').slice(0, 280)
    : undefined;

  const resetQuestionUi = (nextIndex: number) => {
    setIdx(nextIndex);
    setDraftAnswer('');
    setChecked(false);
    setIsCorrect(false);
    setShowHint(false);
    setEliminated([]);
    window.getSelection()?.removeAllRanges();
  };

  const toggleShuffle = () => {
    sfx.click();
    setShuffleOn((prev) => {
      const next = !prev;
      if (next) setShuffleSeed((s) => s + 1);
      return next;
    });
    resetQuestionUi(0);
  };

  const handleReshuffle = () => {
    sfx.click();
    setShuffleSeed((s) => s + 1);
    resetQuestionUi(0);
  };

  const handleCheck = () => {
    if (!activeQ || !draftAnswer.trim()) return;
    const ok = recordPracticeAttempt(activeQ, draftAnswer, `DRILL // ${activeQ.domain}`);
    setIsCorrect(ok);
    setChecked(true);
  };

  const handleSelectMcqChoice = (choiceId: string) => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
    if (!activeQ || checked || eliminated.includes(choiceId)) return;
    setDraftAnswer(choiceId);
    const ok = recordPracticeAttempt(activeQ, choiceId, `DRILL // ${activeQ.domain}`);
    setIsCorrect(ok);
    setChecked(true);
  };

  const toggleElim = (choiceId: string) => {
    sfx.click();
    setEliminated((prev) =>
      prev.includes(choiceId) ? prev.filter((c) => c !== choiceId) : [...prev, choiceId]
    );
  };

  return (
    <div className="space-y-5">
      {/* Billboard campaign header */}
      <BillboardHeader
        kicker="// TARGETED SKILL EXTRACTION"
        title="DRILL // PRACTICE BANK"
        sticker={shuffleOn ? 'SHUFFLE ON' : 'DRILL'}
        rightSlot={
          <>
            <QuickWordTrigger sourceContext={quickWordContext} />
            <CyberButton
              size="md"
              variant={shuffleOn ? 'primary' : 'ghost'}
              aria-pressed={shuffleOn}
              onClick={toggleShuffle}
            >
              <Shuffle className="h-4 w-4" /> {shuffleOn ? 'SHUFFLE: ON' : 'SHUFFLE: OFF'}
            </CyberButton>
            {shuffleOn && filtered.length > 1 && (
              <CyberButton
                size="md"
                variant="ghost"
                aria-label="Reshuffle targets"
                onClick={handleReshuffle}
              >
                <RefreshCw className="h-4 w-4" /> RESHUFFLE
              </CyberButton>
            )}
            <CyberButton size="md" variant="cyan" onClick={() => setDesmosOpen(true)}>
              <Calculator className="h-4 w-4" /> DESMOS
            </CyberButton>
            <CyberButton size="md" variant="ghost" onClick={() => setRefOpen(true)}>
              <BookOpen className="h-4 w-4" /> REFERENCE
            </CyberButton>
          </>
        }
      />

      {/* Filter Bar */}
      <CyberPanel accent="cyan" label={`FILTER MATRIX // ${filtered.length} MATCHING TARGETS`}>
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <select
            aria-label="Filter by section"
            value={section}
            onChange={(e) => {
              setSection(e.target.value as 'ALL' | SatSection);
              resetQuestionUi(0);
            }}
            className="spatial-subcard min-h-[44px] w-full min-w-0 rounded-xl bg-white/[0.05] px-3 py-2 font-mono text-xs text-[#F8FAFC] transition-colors focus:border-[#00F0FF] focus:outline-none"
          >
            <option value="ALL" className="bg-[#0A0C16] text-[#F8FAFC]">
              SECTION: ALL
            </option>
            <option value="RW" className="bg-[#0A0C16] text-[#F8FAFC]">
              READING &amp; WRITING
            </option>
            <option value="MATH" className="bg-[#0A0C16] text-[#F8FAFC]">
              MATH
            </option>
          </select>

          <select
            aria-label="Filter by domain"
            value={domain}
            onChange={(e) => {
              setDomain(e.target.value as 'ALL' | SatDomain);
              resetQuestionUi(0);
            }}
            className="spatial-subcard min-h-[44px] w-full min-w-0 rounded-xl bg-white/[0.05] px-3 py-2 font-mono text-xs text-[#F8FAFC] transition-colors focus:border-[#00F0FF] focus:outline-none"
          >
            <option value="ALL" className="bg-[#0A0C16] text-[#F8FAFC]">
              DOMAIN: ALL
            </option>
            {ALL_DOMAINS.map((d) => (
              <option key={d} value={d} className="bg-[#0A0C16] text-[#F8FAFC]">
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by difficulty"
            value={difficulty}
            onChange={(e) => {
              setDifficulty(e.target.value as 'ALL' | Difficulty);
              resetQuestionUi(0);
            }}
            className="spatial-subcard min-h-[44px] w-full min-w-0 rounded-xl bg-white/[0.05] px-3 py-2 font-mono text-xs text-[#F8FAFC] transition-colors focus:border-[#00F0FF] focus:outline-none"
          >
            <option value="ALL" className="bg-[#0A0C16] text-[#F8FAFC]">
              DIFFICULTY: ALL
            </option>
            <option value="EASY" className="bg-[#0A0C16] text-[#F8FAFC]">
              EASY
            </option>
            <option value="MEDIUM" className="bg-[#0A0C16] text-[#F8FAFC]">
              MEDIUM
            </option>
            <option value="HARD" className="bg-[#0A0C16] text-[#F8FAFC]">
              HARD
            </option>
          </select>

          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as 'ALL' | 'UNSEEN' | 'WRONG' | 'FLAGGED');
              resetQuestionUi(0);
            }}
            className="spatial-subcard min-h-[44px] w-full min-w-0 rounded-xl bg-white/[0.05] px-3 py-2 font-mono text-xs text-[#F8FAFC] transition-colors focus:border-[#00F0FF] focus:outline-none"
          >
            <option value="ALL" className="bg-[#0A0C16] text-[#F8FAFC]">
              STATUS: ALL
            </option>
            <option value="UNSEEN" className="bg-[#0A0C16] text-[#F8FAFC]">
              UNSEEN
            </option>
            <option value="WRONG" className="bg-[#0A0C16] text-[#F8FAFC]">
              PREVIOUSLY WRONG
            </option>
            <option value="FLAGGED" className="bg-[#0A0C16] text-[#F8FAFC]">
              FLAGGED
            </option>
          </select>

          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="search"
              aria-label="Search questions"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                resetQuestionUi(0);
              }}
              placeholder="Search keyword..."
              className="spatial-subcard min-h-[44px] w-full rounded-xl bg-white/[0.05] py-2 pr-3 pl-9 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none"
            />
          </div>
        </div>

        {/* Tactile Quick-Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 px-4 py-2.5">
          {(['ALL', 'UNSEEN', 'WRONG', 'FLAGGED'] as const).map((pill) => {
            const active = status === pill;
            return (
              <motion.button
                key={pill}
                type="button"
                whileTap={prefersReduced ? undefined : TAP_SCALE}
                transition={SPRING_UI}
                onClick={() => {
                  setStatus(pill);
                  resetQuestionUi(0);
                }}
                className={`touch-manipulation min-h-[44px] rounded-xl border px-3 py-1.5 font-mono text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                  active
                    ? 'border-[#00F0FF]/70 bg-[#00F0FF]/15 font-bold text-[#00F0FF]'
                    : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                }`}
              >
                {pill}
              </motion.button>
            );
          })}

          {(section !== 'ALL' ||
            domain !== 'ALL' ||
            difficulty !== 'ALL' ||
            status !== 'ALL' ||
            search.trim() !== '') && (
            <motion.button
              type="button"
              whileTap={prefersReduced ? undefined : TAP_SCALE}
              transition={SPRING_UI}
              onClick={() => {
                setSection('ALL');
                setDomain('ALL');
                setDifficulty('ALL');
                setStatus('ALL');
                setSearch('');
                resetQuestionUi(0);
              }}
              className="spatial-subcard touch-manipulation ml-auto min-h-[44px] rounded-xl border-[#FF003C]/40 px-3 py-1.5 font-mono text-xs text-[#FF6B8B] transition-colors hover:bg-[#FF003C]/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
            >
              RESET FILTERS
            </motion.button>
          )}
        </div>
      </CyberPanel>

      {/* Active Drill Card */}
      {!activeQ ? (
        <CyberPanel focusSurface accent="crimson">
          <div className="p-8 text-center font-mono text-sm text-[#CBD5E1]">
            No questions match the current filters. Try resetting one filter above.
          </div>
        </CyberPanel>
      ) : (
        <div className="space-y-4">
          <CyberPanel
            focusSurface
            accent={activeQ.difficulty === 'HARD' ? 'crimson' : 'yellow'}
            label={`${activeQ.source} • ${activeQ.domain}`}
            rightSlot={
              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : TAP_SCALE}
                transition={SPRING_UI}
                onClick={() => toggleQuestionFlag(activeQ.id)}
                className={`touch-manipulation inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                  state.practiceHistory[activeQ.id]?.flagged
                    ? 'border-[#FCEE09]/70 bg-[#FCEE09]/15 text-[#FCEE09]'
                    : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                }`}
              >
                <Flag className="h-3.5 w-3.5" />
                {state.practiceHistory[activeQ.id]?.flagged ? 'FLAGGED' : 'FLAG'}
              </motion.button>
            }
          >
            <div className="p-4 sm:p-6" data-question-id={activeQ.id}>
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {activeQ.passage && (
                  <div
                    data-shard-selectable="true"
                    className="spatial-subcard min-w-0 rounded-xl p-4 text-[15px] leading-[1.7] text-[#F8FAFC] sm:p-5 lg:col-span-6"
                  >
                    <MathText text={activeQ.passage} className="max-w-prose" />
                  </div>
                )}

                <div className={activeQ.passage ? 'min-w-0 lg:col-span-6' : 'min-w-0 lg:col-span-12'}>
                  <div className="mb-3 flex flex-wrap items-center gap-2 font-mono text-[11px]">
                    <span className="rounded-md bg-[#FCEE09] px-2.5 py-0.5 font-bold text-[#05060C]">
                      TARGET {safeIdx + 1}/{filtered.length}
                    </span>
                    <span className="rounded-md border border-[#00F0FF]/40 bg-[#00F0FF]/10 px-2 py-0.5 text-[#00F0FF]">
                      {activeQ.section}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 ${
                        activeQ.difficulty === 'HARD'
                          ? 'border-[#FF003C]/50 bg-[#FF003C]/10 text-[#FF6B8B]'
                          : 'border-white/20 bg-white/[0.04] text-[#CBD5E1]'
                      }`}
                    >
                      {activeQ.difficulty}
                    </span>
                  </div>

                  <div data-shard-selectable="true" className="mb-4">
                    <MathText
                      text={activeQ.prompt}
                      className="max-w-prose text-base font-medium leading-relaxed text-[#F8FAFC]"
                    />
                  </div>

                  {activeQ.format === 'MCQ' && activeQ.choices ? (
                    <div className="space-y-2.5">
                      {activeQ.choices.map((c) => {
                        const selected = draftAnswer === c.id;
                        const elim = eliminated.includes(c.id);
                        const isRightChoice = checked && isAnswerCorrect(activeQ, c.id);
                        const isWrongSelected = checked && selected && !isRightChoice;

                        return (
                          <div key={c.id} className="flex items-stretch gap-2">
                            <motion.button
                              type="button"
                              disabled={checked}
                              whileTap={checked || elim || prefersReduced ? undefined : TAP_SCALE}
                              transition={SPRING_UI}
                              onClick={() => handleSelectMcqChoice(c.id)}
                              className={`touch-manipulation flex min-h-[48px] flex-1 items-start gap-3 rounded-xl border px-4 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                                isRightChoice
                                  ? 'border-[#00FF9F]/75 bg-[#00FF9F]/15 text-[#F8FAFC]'
                                  : isWrongSelected
                                  ? 'border-[#FF003C]/75 bg-[#FF003C]/15 text-[#F8FAFC]'
                                  : selected
                                  ? 'border-[#FCEE09]/75 bg-[#FCEE09]/15 text-[#F8FAFC]'
                                  : elim
                                  ? 'border-white/10 bg-white/[0.02] text-[#94A3B8] opacity-55 line-through'
                                  : 'spatial-subcard text-[#F8FAFC] hover:border-[#00F0FF]/60 hover:bg-white/[0.08]'
                              }`}
                            >
                              <span className="mt-0.5 flex h-6 w-6 shrink-0 select-none items-center justify-center rounded-md border border-[#00F0FF]/45 font-mono text-xs font-bold text-[#00F0FF]">
                                {c.id}
                              </span>
                              <div
                                data-shard-selectable="true"
                                className="min-w-0 flex-1 select-text text-sm"
                              >
                                <MathText text={c.text} />
                              </div>
                            </motion.button>

                            {!checked && (
                              <motion.button
                                type="button"
                                aria-label={`Eliminate ${c.id}`}
                                whileTap={prefersReduced ? undefined : TAP_SCALE}
                                transition={SPRING_UI}
                                onClick={() => toggleElim(c.id)}
                                className={`touch-manipulation min-h-[48px] min-w-[44px] w-11 shrink-0 rounded-xl border font-mono text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                                  elim
                                    ? 'border-[#FF003C]/50 bg-[#FF003C]/15 text-[#FF6B8B]'
                                    : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                                }`}
                              >
                                ×
                              </motion.button>
                            )}
                          </div>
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
                        type="text"
                        disabled={checked}
                        maxLength={8}
                        value={draftAnswer}
                        onChange={(e) =>
                          setDraftAnswer(e.target.value.replace(/[^0-9./-]/g, ''))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !checked) handleCheck();
                        }}
                        placeholder="Enter number or fraction..."
                        className="mt-2 min-h-[44px] w-full max-w-xs rounded-xl border border-[#FCEE09]/55 bg-[#080A12]/80 px-3.5 py-2.5 font-mono text-lg font-bold text-[#FCEE09] placeholder-[#94A3B8] focus:border-[#FCEE09] focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Hint & Check Controls */}
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    {!checked && activeQ.format === 'GRID_IN' && (
                      <CyberButton
                        variant="primary"
                        disabled={!draftAnswer.trim()}
                        onClick={handleCheck}
                      >
                        VERIFY ANSWER
                      </CyberButton>
                    )}

                    {!checked && activeQ.format === 'MCQ' && (
                      <span className="font-mono text-[11px] tracking-wider text-[#00F0FF]">
                        // CLICK ANY CHOICE TO CHECK &amp; REVEAL RATIONALE
                      </span>
                    )}

                    {activeQ.hint && (
                      <CyberButton
                        size="md"
                        variant="ghost"
                        onClick={() => setShowHint((h) => !h)}
                      >
                        <HelpCircle className="h-3.5 w-3.5 text-[#00F0FF]" />
                        {showHint ? 'HIDE HINT' : 'SHOW HINT'}
                      </CyberButton>
                    )}
                  </div>

                  {showHint && activeQ.hint && (
                    <div className="mt-3 rounded-r-xl border border-white/10 border-l-2 border-l-[#00F0FF] bg-[#00F0FF]/10 p-3.5 text-xs text-[#F8FAFC]">
                      <div className="mb-1 font-mono text-[10px] font-bold text-[#00F0FF]">
                        TACTICAL HINT
                      </div>
                      <p data-shard-selectable="true" className="max-w-prose leading-relaxed">
                        {activeQ.hint}
                      </p>
                    </div>
                  )}

                  {checked && (
                    <div className="mt-4 space-y-3">
                      <div
                        className={`rounded-xl border p-4 ${
                          isCorrect
                            ? 'border-[#00FF9F]/60 bg-[#00FF9F]/10'
                            : 'border-[#FF003C]/60 bg-[#FF003C]/10'
                        }`}
                      >
                        <div className="flex items-center gap-2 font-mono text-xs font-bold">
                          {isCorrect ? (
                            <>
                              <CheckCircle2 className="h-4 w-4 text-[#00FF9F]" />
                              <span className="text-[#00FF9F]">
                                TARGET VERIFIED (+15 XP)
                              </span>
                            </>
                          ) : (
                            <>
                              <XCircle className="h-4 w-4 text-[#FF6B8B]" />
                              <span className="text-[#FF6B8B]">
                                MISMATCH — CORRECT KEY: {activeQ.answer} (SENT TO GLITCH LOG)
                              </span>
                            </>
                          )}
                        </div>
                        <div data-shard-selectable="true" className="mt-2">
                          <MathText
                            text={activeQ.explanation}
                            className="max-w-prose text-sm leading-relaxed text-[#F8FAFC]"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Prev / Jump / Next Bar */}
              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4 pb-1">
                <CyberButton
                  size="md"
                  variant="ghost"
                  disabled={safeIdx === 0}
                  onClick={() => resetQuestionUi(Math.max(0, safeIdx - 1))}
                >
                  <ChevronLeft className="h-4 w-4" /> PREV TARGET
                </CyberButton>

                <select
                  aria-label="Jump to target question"
                  value={safeIdx}
                  onChange={(e) => resetQuestionUi(Number(e.target.value))}
                  className="spatial-subcard min-h-[44px] max-w-full min-w-0 rounded-xl bg-white/[0.05] px-3 py-2 font-mono text-xs text-[#F8FAFC] focus:border-[#00F0FF] focus:outline-none"
                >
                  {filtered.map((qItem, i) => (
                    <option key={qItem.id} value={i} className="bg-[#0A0C16] text-[#F8FAFC]">
                      TARGET {i + 1} / {filtered.length} ({qItem.section})
                    </option>
                  ))}
                </select>

                <CyberButton
                  size="md"
                  variant="cyan"
                  disabled={safeIdx >= filtered.length - 1}
                  onClick={() => resetQuestionUi(Math.min(filtered.length - 1, safeIdx + 1))}
                >
                  NEXT TARGET <ChevronRight className="h-4 w-4" />
                </CyberButton>
              </div>
            </div>
          </CyberPanel>

          {checked && activeQ.format === 'MCQ' && (
            <div data-shard-selectable="true">
              <ChoiceBreakdown question={activeQ} selectedChoiceId={draftAnswer} />
            </div>
          )}
        </div>
      )}

      <DesmosDrawer isOpen={desmosOpen} onClose={() => setDesmosOpen(false)} />
      <ReferenceSheetModal isOpen={refOpen} onClose={() => setRefOpen(false)} />
      <SelectionShardTrigger defaultContext={quickWordContext} resetKey={activeQ?.id} />
    </div>
  );
}
