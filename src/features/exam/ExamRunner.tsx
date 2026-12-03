import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  BookOpen,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Flag,
  Grid,
  Highlighter,
  LogOut,
  Send,
  Shuffle,
  StickyNote,
  Trash2,
} from 'lucide-react';
import type { ExamAttempt, MockExam, Question } from '../../types/sat';
import { isAnswerCorrect, scaleSectionScore } from '../../lib/scoring';
import { sfx } from '../../lib/sfx';
import { SPRING_UI, TAP_SCALE } from '../../lib/motion';
import { CyberButton } from '../../components/ui/CyberButton';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { MathText } from '../../components/ui/MathText';
import { QuickWordTrigger, SelectionShardTrigger } from '../../components/ui/SelectionShardTrigger';
import { shuffleArray } from '../shards/activeRecall/recallUtils';
import { DesmosDrawer } from './DesmosDrawer';
import { ReferenceSheetModal } from './ReferenceSheetModal';

interface ExamRunnerProps {
  exam: MockExam;
  questionsById: Map<string, Question>;
  initialShuffleQuestions?: boolean;
  onComplete: (
    attempt: ExamAttempt,
    wrongItems: { questionId: string; wrongAnswer: string }[]
  ) => void;
  onAbort: () => void;
}

interface HighlightMark {
  id: string;
  text: string;
  color: 'yellow' | 'cyan' | 'crimson';
}

export function ExamRunner({
  exam,
  questionsById,
  initialShuffleQuestions = false,
  onComplete,
  onAbort,
}: ExamRunnerProps) {
  const prefersReduced = useReducedMotion();
  const [moduleIdx, setModuleIdx] = useState(0);
  const [qIdx, setQIdx] = useState(0);
  const [shuffleEnabled, setShuffleEnabled] = useState(initialShuffleQuestions);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [eliminated, setEliminated] = useState<Record<string, string[]>>({});
  const [eliminatorMode, setEliminatorMode] = useState(false);
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [showNoteBox, setShowNoteBox] = useState(false);
  const [highlights, setHighlights] = useState<Record<string, HighlightMark[]>>({});
  const [showMatrix, setShowMatrix] = useState(false);
  const [hideTimer, setHideTimer] = useState(false);
  const [desmosOpen, setDesmosOpen] = useState(false);
  const [refOpen, setRefOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<'PASSAGE' | 'QUESTION'>('QUESTION');

  const currentModule = exam.modules[moduleIdx];
  const moduleQuestions = useMemo(() => {
    const base = currentModule.questionIds
      .map((id) => questionsById.get(id))
      .filter((q): q is Question => Boolean(q));
    return shuffleEnabled ? shuffleArray(base) : base;
  }, [currentModule.questionIds, questionsById, shuffleEnabled]);

  const [secondsLeft, setSecondsLeft] = useState(currentModule.durationMinutes * 60);
  const totalElapsedRef = useRef(0);
  const passageContainerRef = useRef<HTMLDivElement>(null);
  const hasSubmittedRef = useRef(false);
  const expiredModuleRef = useRef<number | null>(null);

  useEffect(() => {
    setSecondsLeft(currentModule.durationMinutes * 60);
    setQIdx(0);
    setShowMatrix(false);
    expiredModuleRef.current = null;
  }, [moduleIdx, currentModule.durationMinutes]);

  const currentQ = moduleQuestions[qIdx];

  useEffect(() => {
    if (!currentQ?.passage) setMobilePane('QUESTION');
  }, [currentQ?.id, currentQ?.passage]);

  useEffect(() => {
    window.getSelection()?.removeAllRanges();
  }, [moduleIdx, qIdx]);

  const finishExam = () => {
    if (hasSubmittedRef.current) return;
    hasSubmittedRef.current = true;

    let rwRaw = 0;
    let rwTotal = 0;
    let mathRaw = 0;
    let mathTotal = 0;
    const wrongItems: { questionId: string; wrongAnswer: string }[] = [];

    for (const mod of exam.modules) {
      for (const qId of mod.questionIds) {
        const q = questionsById.get(qId);
        if (!q) continue;
        const ans = answers[qId];
        const ok = isAnswerCorrect(q, ans);
        if (q.section === 'RW') {
          rwTotal += 1;
          if (ok) rwRaw += 1;
        } else {
          mathTotal += 1;
          if (ok) mathRaw += 1;
        }
        if (!ok) {
          wrongItems.push({ questionId: qId, wrongAnswer: ans || 'BLANK' });
        }
      }
    }

    const rwScaled = scaleSectionScore(rwRaw, rwTotal);
    const mathScaled = scaleSectionScore(mathRaw, mathTotal);
    const totalScaled = rwScaled + mathScaled;
    const xpEarned = 80 + (rwRaw + mathRaw) * 12;

    const attempt: ExamAttempt = {
      id: `att-${Date.now()}`,
      examId: exam.id,
      examTitle: exam.title,
      completedAt: new Date().toISOString(),
      rwRaw,
      rwTotal,
      mathRaw,
      mathTotal,
      rwScaled,
      mathScaled,
      totalScaled,
      durationSeconds: totalElapsedRef.current,
      answers,
      flaggedIds: Object.keys(flagged).filter((k) => flagged[k]),
      xpEarned,
    };

    onComplete(attempt, wrongItems);
  };

  const finishExamRef = useRef(finishExam);
  finishExamRef.current = finishExam;

  useEffect(() => {
    const timer = window.setInterval(() => {
      totalElapsedRef.current += 1;
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (secondsLeft > 0) return;
    if (expiredModuleRef.current === moduleIdx) return;
    expiredModuleRef.current = moduleIdx;

    if (moduleIdx < exam.modules.length - 1) {
      const nextIdx = moduleIdx + 1;
      sfx.breach();
      setSecondsLeft(exam.modules[nextIdx].durationMinutes * 60);
      setModuleIdx(nextIdx);
    } else {
      finishExamRef.current();
    }
  }, [secondsLeft, moduleIdx, exam.modules]);

  if (!currentQ) {
    return (
      <CyberPanel focusSurface accent="crimson" label="SIMULATION">
        <div className="p-8 text-center">
          <p className="font-mono text-sm text-[#FF5E84]">No questions found in this module.</p>
          <CyberButton className="mt-4" onClick={onAbort}>
            RETURN TO LOBBY
          </CyberButton>
        </div>
      </CyberPanel>
    );
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');
  const lowTime = secondsLeft <= 300;

  const qMarks = highlights[currentQ.id] ?? [];
  const qElim = eliminated[currentQ.id] ?? [];

  const applyHighlight = (color: 'yellow' | 'cyan' | 'crimson') => {
    const sel = window.getSelection();
    const selectedText = sel?.toString().trim() ?? '';
    if (!selectedText || selectedText.length < 2) return;
    if (
      passageContainerRef.current &&
      sel?.anchorNode &&
      !passageContainerRef.current.contains(sel.anchorNode)
    ) {
      return;
    }
    sfx.lockIn();
    setHighlights((prev) => ({
      ...prev,
      [currentQ.id]: [
        ...(prev[currentQ.id] ?? []),
        { id: `${Date.now()}`, text: selectedText.slice(0, 220), color },
      ],
    }));
    sel?.removeAllRanges();
  };

  const clearHighlights = () => {
    sfx.click();
    setHighlights((prev) => ({ ...prev, [currentQ.id]: [] }));
  };

  const toggleEliminate = (choiceId: string) => {
    sfx.click();
    setEliminated((prev) => {
      const cur = prev[currentQ.id] ?? [];
      const next = cur.includes(choiceId)
        ? cur.filter((c) => c !== choiceId)
        : [...cur, choiceId];
      return { ...prev, [currentQ.id]: next };
    });
  };

  const selectAnswer = (val: string) => {
    sfx.lockIn();
    setAnswers((prev) => ({ ...prev, [currentQ.id]: val }));
  };

  const handleNextModuleOrSubmit = () => {
    if (moduleIdx < exam.modules.length - 1) {
      sfx.breach();
      setModuleIdx((m) => m + 1);
    } else {
      finishExam();
    }
  };

  return (
    <div className="flex min-h-[calc(100dvh-5.5rem)] flex-col gap-3">
      {/* Top Bluebook Exam HUD */}
      <header className="spatial-glass relative flex flex-wrap items-center justify-between gap-2 overflow-hidden rounded-2xl border-white/14 px-3 py-2.5 sm:px-5">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 right-4 left-4 h-px bg-gradient-to-r from-transparent via-[#00F0FF]/45 to-transparent"
        />
        <div className="min-w-0">
          <div className="font-mono text-[10px] uppercase tracking-widest text-[#00F0FF]">
            {exam.title} • MODULE {moduleIdx + 1}/{exam.modules.length}
          </div>
          <h1 className="hud-label truncate text-lg font-bold text-white sm:text-xl">
            {currentModule.title}
          </h1>
        </div>

        {/* Center Timer */}
        <div className="flex items-center gap-2">
          <div
            className={`flex min-h-[44px] items-center gap-2 rounded-xl border px-3 py-2 font-mono text-sm font-bold tabular-nums ${
              lowTime
                ? 'border-[#FF003C]/70 bg-[#FF003C]/15 text-[#FF6B8B]'
                : 'border-[#FCEE09]/45 bg-white/[0.05] text-[#FCEE09]'
            }`}
          >
            <Clock className="h-4 w-4" />
            <span>{hideTimer ? '--:--' : `${mm}:${ss}`}</span>
          </div>
          <motion.button
            type="button"
            aria-label={hideTimer ? 'Show timer' : 'Hide timer'}
            whileTap={prefersReduced ? undefined : TAP_SCALE}
            transition={SPRING_UI}
            onClick={() => setHideTimer((h) => !h)}
            className="spatial-subcard touch-manipulation inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#CBD5E1] transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
          >
            {hideTimer ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          </motion.button>
        </div>

        {/* Right Bluebook Tools */}
        <div className="flex flex-wrap items-center gap-2">
          <QuickWordTrigger sourceContext={currentQ.passage || currentQ.prompt} />
          <CyberButton
            size="md"
            variant="cyan"
            aria-label="Open Desmos graphing calculator"
            onClick={() => setDesmosOpen(true)}
          >
            <Calculator className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">DESMOS</span>
          </CyberButton>
          <CyberButton
            size="md"
            variant="ghost"
            aria-label="Open SAT math reference sheet"
            onClick={() => setRefOpen(true)}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">REFERENCE</span>
          </CyberButton>
          <CyberButton
            size="md"
            variant="crimson"
            aria-label="Exit exam simulation"
            onClick={onAbort}
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">EXIT</span>
          </CyberButton>
        </div>
      </header>

      {/* Mobile / iPad Portrait Pane Switcher when passage exists */}
      {currentQ.passage && (
        <div className="spatial-glass-focus grid grid-cols-2 gap-1.5 rounded-2xl p-1.5 lg:hidden">
          <motion.button
            type="button"
            whileTap={prefersReduced ? undefined : TAP_SCALE}
            transition={SPRING_UI}
            onClick={() => setMobilePane('PASSAGE')}
            className={`touch-manipulation min-h-[44px] rounded-xl border font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
              mobilePane === 'PASSAGE'
                ? 'border-[#00F0FF]/60 bg-[#00F0FF]/15 text-[#00F0FF]'
                : 'border-transparent text-[#CBD5E1] hover:text-white'
            }`}
          >
            PASSAGE / STIMULUS
          </motion.button>
          <motion.button
            type="button"
            whileTap={prefersReduced ? undefined : TAP_SCALE}
            transition={SPRING_UI}
            onClick={() => setMobilePane('QUESTION')}
            className={`touch-manipulation min-h-[44px] rounded-xl border font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
              mobilePane === 'QUESTION'
                ? 'border-[#FCEE09]/60 bg-[#FCEE09]/15 text-[#FCEE09]'
                : 'border-transparent text-[#CBD5E1] hover:text-white'
            }`}
          >
            QUESTION #{qIdx + 1}
          </motion.button>
        </div>
      )}

      {/* Split-Screen Bluebook Workspace */}
      <div
        className={`grid flex-1 gap-3 ${
          currentQ.passage ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {/* Left Pane: High-Contrast Frosted Passage + Highlighter + Notes */}
        {currentQ.passage && (
          <section
            aria-label="Reading passage"
            className={`bb-frame relative min-w-0 flex-col overflow-hidden p-4 sm:p-6 ${
              mobilePane === 'PASSAGE' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-0 right-4 left-4 h-px bg-gradient-to-r from-transparent via-[#00F0FF]/40 to-transparent"
            />
            {/* Highlighter Toolbar */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
              <div className="flex flex-wrap items-center gap-1 font-mono text-[11px] text-[#CBD5E1]">
                <Highlighter className="mr-1 h-3.5 w-3.5 text-[#FCEE09]" />
                <span className="mr-1 hidden sm:inline">Select text &amp; tag:</span>
                <motion.button
                  type="button"
                  whileTap={prefersReduced ? undefined : TAP_SCALE}
                  transition={SPRING_UI}
                  onClick={() => applyHighlight('yellow')}
                  title="Highlight Yellow"
                  aria-label="Highlight selection yellow"
                  className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors hover:bg-white/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                >
                  <span aria-hidden="true" className="h-5 w-5 rounded-md border border-[#FCEE09] bg-[#FCEE09]/45" />
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={prefersReduced ? undefined : TAP_SCALE}
                  transition={SPRING_UI}
                  onClick={() => applyHighlight('cyan')}
                  title="Highlight Cyan"
                  aria-label="Highlight selection cyan"
                  className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors hover:bg-white/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                >
                  <span aria-hidden="true" className="h-5 w-5 rounded-md border border-[#00F0FF] bg-[#00F0FF]/40" />
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={prefersReduced ? undefined : TAP_SCALE}
                  transition={SPRING_UI}
                  onClick={() => applyHighlight('crimson')}
                  title="Highlight Crimson"
                  aria-label="Highlight selection crimson"
                  className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors hover:bg-white/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                >
                  <span aria-hidden="true" className="h-5 w-5 rounded-md border border-[#FF003C] bg-[#FF003C]/40" />
                </motion.button>
                {qMarks.length > 0 && (
                  <motion.button
                    type="button"
                    whileTap={prefersReduced ? undefined : TAP_SCALE}
                    transition={SPRING_UI}
                    onClick={clearHighlights}
                    className="spatial-subcard touch-manipulation ml-1 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs text-[#CBD5E1] transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> CLEAR
                  </motion.button>
                )}
              </div>

              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : TAP_SCALE}
                transition={SPRING_UI}
                onClick={() => setShowNoteBox((s) => !s)}
                className={`touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                  showNoteBox || notes[currentQ.id]
                    ? 'border-[#FCEE09]/60 bg-[#FCEE09]/12 text-[#FCEE09]'
                    : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                }`}
              >
                <StickyNote className="h-3.5 w-3.5" />
                NOTE
              </motion.button>
            </div>

            {showNoteBox && (
              <div className="spatial-subcard mb-3 rounded-xl border-[#FCEE09]/40 p-3">
                <textarea
                  rows={2}
                  value={notes[currentQ.id] ?? ''}
                  onChange={(e) =>
                    setNotes((prev) => ({ ...prev, [currentQ.id]: e.target.value }))
                  }
                  placeholder="Scratch note for this passage..."
                  className="w-full resize-y bg-transparent font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:outline-none"
                />
              </div>
            )}

            <div
              ref={passageContainerRef}
              data-shard-selectable="true"
              className="max-w-prose flex-1 overflow-y-auto pr-1 text-[15.5px] leading-[1.68] text-[#F8FAFC] sm:text-base"
            >
              <MathText text={currentQ.passage} />
            </div>

            {qMarks.length > 0 && (
              <div className="mt-3 border-t border-white/10 pt-2.5">
                <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-[#CBD5E1]">
                  CAPTURED HIGHLIGHTS ({qMarks.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {qMarks.map((m) => (
                    <mark
                      key={m.id}
                      className={`sat-hl-${m.color} rounded px-1 font-sans text-xs`}
                    >
                      “{m.text}”
                    </mark>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Right Pane: High-Contrast Frosted Question & Options */}
        <section
          aria-label="Question and answer options"
          data-question-id={currentQ.id}
          className={`bb-frame relative min-w-0 flex-col justify-between overflow-hidden p-4 sm:p-6 ${
            currentQ.passage && mobilePane !== 'QUESTION' ? 'hidden lg:flex' : 'flex'
          } ${!currentQ.passage ? 'mx-auto w-full max-w-3xl' : ''}`}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-4 left-4 h-px bg-gradient-to-r from-transparent via-[#FCEE09]/40 to-transparent"
          />
          <div>
            {/* Question Header Bar */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-[#FCEE09] px-2.5 py-1 font-mono text-xs font-extrabold text-[#05060C]">
                  Q{qIdx + 1}
                </span>
                <span className="rounded-md border border-[#00F0FF]/35 bg-[#00F0FF]/10 px-2 py-0.5 font-mono text-[10px] text-[#00F0FF]">
                  {currentQ.domain}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <motion.button
                  type="button"
                  aria-pressed={shuffleEnabled}
                  aria-label="Toggle shuffle module questions"
                  whileTap={prefersReduced ? undefined : TAP_SCALE}
                  transition={SPRING_UI}
                  onClick={() => {
                    sfx.click();
                    setShuffleEnabled((prev) => !prev);
                    setQIdx(0);
                    setShowMatrix(false);
                    window.getSelection()?.removeAllRanges();
                  }}
                  className={`touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                    shuffleEnabled
                      ? 'border-[#00F0FF]/70 bg-[#00F0FF]/15 text-[#00F0FF]'
                      : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  <span>SHUFFLE: {shuffleEnabled ? 'ON' : 'OFF'}</span>
                </motion.button>

                {currentQ.format === 'MCQ' && (
                  <motion.button
                    type="button"
                    aria-pressed={eliminatorMode}
                    whileTap={prefersReduced ? undefined : TAP_SCALE}
                    transition={SPRING_UI}
                    onClick={() => {
                      sfx.click();
                      setEliminatorMode((m) => !m);
                    }}
                    className={`touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                      eliminatorMode
                        ? 'border-[#FF003C]/70 bg-[#FF003C]/15 text-[#FF6B8B]'
                        : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                    }`}
                  >
                    <span className="line-through">ABC</span>
                    <span>ELIMINATE</span>
                  </motion.button>
                )}

                <motion.button
                  type="button"
                  aria-pressed={Boolean(flagged[currentQ.id])}
                  whileTap={prefersReduced ? undefined : TAP_SCALE}
                  transition={SPRING_UI}
                  onClick={() => {
                    sfx.click();
                    setFlagged((prev) => ({ ...prev, [currentQ.id]: !prev[currentQ.id] }));
                  }}
                  className={`touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                    flagged[currentQ.id]
                      ? 'border-[#FCEE09]/70 bg-[#FCEE09]/15 text-[#FCEE09]'
                      : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>{flagged[currentQ.id] ? 'FLAGGED' : 'MARK FOR REVIEW'}</span>
                </motion.button>
              </div>
            </div>

            {/* Prompt */}
            <div data-shard-selectable="true" className="mb-5">
              <MathText
                text={currentQ.prompt}
                className="max-w-prose text-base font-medium leading-relaxed text-[#F8FAFC]"
              />
            </div>

            {/* Choices or Grid-In SPR */}
            {currentQ.format === 'MCQ' && currentQ.choices ? (
              <div className="space-y-2.5">
                {currentQ.choices.map((c) => {
                  const selected = answers[currentQ.id] === c.id;
                  const isElim = qElim.includes(c.id);
                  return (
                    <div key={c.id} className="flex items-stretch gap-2">
                      <motion.button
                        type="button"
                        whileTap={isElim || prefersReduced ? undefined : TAP_SCALE}
                        transition={SPRING_UI}
                        onClick={() => {
                          const sel = window.getSelection();
                          if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
                            return;
                          }
                          if (eliminatorMode) {
                            toggleEliminate(c.id);
                          } else if (!isElim) {
                            selectAnswer(c.id);
                          }
                        }}
                        className={`touch-manipulation flex min-h-[48px] flex-1 items-start gap-3 rounded-xl border px-4 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                          selected
                            ? 'border-[#FCEE09]/80 bg-[#FCEE09]/15 text-[#F8FAFC]'
                            : isElim
                            ? 'border-white/10 bg-white/[0.02] text-[#94A3B8] opacity-50 line-through'
                            : 'spatial-subcard text-[#F8FAFC] hover:border-[#00F0FF]/60 hover:bg-white/[0.08]'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-6 w-6 shrink-0 select-none items-center justify-center rounded-lg border font-mono text-xs font-bold ${
                            selected
                              ? 'border-[#FCEE09] bg-[#FCEE09] text-[#05060C]'
                              : 'border-[#00F0FF]/45 text-[#00F0FF]'
                          }`}
                        >
                          {c.id}
                        </span>
                        <div data-shard-selectable="true" className="min-w-0 flex-1 select-text text-sm">
                          <MathText text={c.text} />
                        </div>
                      </motion.button>

                      <motion.button
                        type="button"
                        aria-label={`Eliminate option ${c.id}`}
                        whileTap={prefersReduced ? undefined : TAP_SCALE}
                        transition={SPRING_UI}
                        onClick={() => toggleEliminate(c.id)}
                        title={isElim ? 'Restore option' : 'Cross out option'}
                        className={`touch-manipulation min-h-[48px] min-w-[44px] shrink-0 rounded-xl border font-mono text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                          isElim
                            ? 'border-[#FF003C]/60 bg-[#FF003C]/15 text-[#FF6B8B]'
                            : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                        }`}
                      >
                        ×
                      </motion.button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="spatial-subcard rounded-xl border-[#00F0FF]/35 p-4">
                <label
                  htmlFor={`spr-${currentQ.id}`}
                  className="hud-label block text-xs font-bold text-[#00F0FF]"
                >
                  STUDENT-PRODUCED RESPONSE (GRID-IN)
                </label>
                <p className="mt-1 font-mono text-[11px] text-[#CBD5E1]">
                  Enter integer, decimal, or fraction (e.g. -2, 4.57, 12/5). Max 6 characters.
                </p>
                <input
                  id={`spr-${currentQ.id}`}
                  type="text"
                  maxLength={8}
                  value={answers[currentQ.id] ?? ''}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/[^0-9./-]/g, '');
                    setAnswers((prev) => ({ ...prev, [currentQ.id]: clean }));
                  }}
                  placeholder="Type answer..."
                  className="mt-3 min-h-[44px] w-full max-w-xs rounded-xl border border-[#FCEE09]/60 bg-[#05060C]/80 px-3.5 py-2.5 font-mono text-lg font-bold text-[#FCEE09] placeholder-[#94A3B8] focus:border-[#FCEE09] focus:outline-none"
                />
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Bottom Question Navigator Bar & Popover Sibling (prevents nested backdrop-filter) */}
      <div className="relative">
        {showMatrix && (
          <div
            data-question-matrix="true"
            className="spatial-glass-focus absolute bottom-full left-1/2 z-30 mb-2 w-80 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-2xl border-[#00F0FF]/45 p-3.5 shadow-2xl"
          >
            <div className="mb-2.5 flex items-center justify-between font-mono text-[11px] text-[#00F0FF]">
              <span>QUESTION MATRIX</span>
              <span className="text-[#CBD5E1]">
                {moduleQuestions.filter((q) => Boolean(answers[q.id])).length}/
                {moduleQuestions.length} DONE
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-6">
              {moduleQuestions.map((mq, idx) => {
                const isCurrent = idx === qIdx;
                const isAnswered = Boolean(answers[mq.id]);
                const isFlagged = Boolean(flagged[mq.id]);
                return (
                  <motion.button
                    key={mq.id}
                    type="button"
                    whileTap={prefersReduced ? undefined : TAP_SCALE}
                    transition={SPRING_UI}
                    onClick={() => {
                      sfx.click();
                      setQIdx(idx);
                      setShowMatrix(false);
                    }}
                    className={`relative touch-manipulation min-h-[44px] rounded-xl border font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                      isCurrent
                        ? 'border-white bg-[#FCEE09] text-[#05060C]'
                        : isAnswered
                        ? 'border-[#00F0FF]/60 bg-[#00F0FF]/20 text-[#00F0FF]'
                        : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                    }`}
                  >
                    {idx + 1}
                    {isFlagged && (
                      <span
                        aria-label="Flagged"
                        className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-[#FF003C]"
                      />
                    )}
                  </motion.button>
                );
              })}
            </div>
          </div>
        )}

        <footer className="spatial-glass relative flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-2xl px-3 py-2.5 sm:px-5">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-4 left-4 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent"
          />
          <CyberButton
            size="md"
            variant="ghost"
            disabled={qIdx === 0}
            onClick={() => setQIdx((i) => Math.max(0, i - 1))}
          >
            <ChevronLeft className="h-4 w-4" /> PREV
          </CyberButton>

          <CyberButton size="md" variant="cyan" onClick={() => setShowMatrix((s) => !s)}>
            <Grid className="h-3.5 w-3.5" />
            QUESTION {qIdx + 1} OF {moduleQuestions.length}
          </CyberButton>

          <div className="flex items-center gap-2">
            {qIdx < moduleQuestions.length - 1 ? (
              <CyberButton
                size="md"
                variant="primary"
                onClick={() => setQIdx((i) => Math.min(moduleQuestions.length - 1, i + 1))}
              >
                NEXT <ChevronRight className="h-4 w-4" />
              </CyberButton>
            ) : (
              <CyberButton size="md" variant="primary" onClick={handleNextModuleOrSubmit}>
                <Send className="h-3.5 w-3.5" />
                {moduleIdx < exam.modules.length - 1 ? 'NEXT MODULE' : 'SUBMIT EXAM'}
              </CyberButton>
            )}
          </div>
        </footer>
      </div>

      <DesmosDrawer isOpen={desmosOpen} onClose={() => setDesmosOpen(false)} />
      <ReferenceSheetModal isOpen={refOpen} onClose={() => setRefOpen(false)} />
      <SelectionShardTrigger
        defaultContext={currentQ.passage || currentQ.prompt}
        resetKey={`${moduleIdx}:${currentQ.id}`}
      />
    </div>
  );
}
