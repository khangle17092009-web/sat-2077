import { useMemo, useState } from 'react';
import { Clock, FileCheck2, Play, Shuffle, Terminal } from 'lucide-react';
import { useApp } from '../../store/AppContext';
import type { ExamAttempt } from '../../types/sat';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { CyberButton } from '../../components/ui/CyberButton';
import { BillboardHeader } from '../../components/ui/BillboardHeader';
import { ExamRunner } from './ExamRunner';
import { ExamReport } from './ExamReport';

export function SimulationModule() {
  const {
    exams,
    questions,
    state,
    activeExamId,
    startExam,
    exitExam,
    recordExamAttempt,
    setRoute,
  } = useApp();

  const [viewingAttempt, setViewingAttempt] = useState<ExamAttempt | null>(null);
  const [shuffleQuestions, setShuffleQuestions] = useState(false);

  const questionsById = useMemo(
    () => new Map(questions.map((q) => [q.id, q])),
    [questions]
  );

  const activeExam = useMemo(
    () => exams.find((e) => e.id === activeExamId),
    [exams, activeExamId]
  );

  if (activeExam) {
    return (
      <ExamRunner
        key={activeExam.id}
        exam={activeExam}
        questionsById={questionsById}
        initialShuffleQuestions={shuffleQuestions}
        onAbort={exitExam}
        onComplete={(attempt, wrongItems) => {
          recordExamAttempt(attempt, wrongItems);
          exitExam();
          setViewingAttempt(attempt);
        }}
      />
    );
  }

  if (viewingAttempt) {
    const examObj = exams.find((e) => e.id === viewingAttempt.examId);
    return (
      <ExamReport
        attempt={viewingAttempt}
        exam={examObj}
        questionsById={questionsById}
        onBack={() => setViewingAttempt(null)}
        onGoGlitchLog={() => {
          setViewingAttempt(null);
          setRoute('GLITCH_LOG');
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <BillboardHeader
        kicker="// BLUEBOOK SIMULATION ENGINE"
        title="SIMULATION // EXAM"
        subtitle="Full-length digital SAT simulation in Focus Mode."
        sticker={shuffleQuestions ? 'SHUFFLE ON' : 'MOCK'}
        rightSlot={
          <button
            type="button"
            aria-pressed={shuffleQuestions}
            aria-label="Toggle shuffle questions"
            onClick={() => setShuffleQuestions((s) => !s)}
            className={`touch-manipulation inline-flex min-h-[44px] items-center gap-2 rounded-md border px-3.5 py-2 font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
              shuffleQuestions
                ? 'border-[#00F0FF]/70 bg-[#00F0FF]/15 text-[#00F0FF]'
                : 'spatial-subcard text-[#CBD5E1] hover:text-white'
            }`}
          >
            <Shuffle className="h-3.5 w-3.5 shrink-0" />
            <span>SHUFFLE QUESTIONS: {shuffleQuestions ? 'ON' : 'OFF'}</span>
          </button>
        }
      />

      {/* Available Exams */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {exams.map((exam) => {
          const totalQ = exam.modules.reduce((s, m) => s + m.questionIds.length, 0);
          const totalMin = exam.modules.reduce((s, m) => s + m.durationMinutes, 0);
          return (
            <CyberPanel
              key={exam.id}
              accent={exam.difficulty === 'HARD' ? 'crimson' : 'yellow'}
              label={exam.source}
            >
              <div className="flex flex-1 flex-col justify-between p-5">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="hud-display text-lg font-bold text-white">{exam.title}</h2>
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold ${
                        exam.difficulty === 'HARD'
                          ? 'border-[#FF003C]/50 bg-[#FF003C]/15 text-[#FF4D79]'
                          : 'border-[#FCEE09]/50 bg-[#FCEE09]/15 text-[#FCEE09]'
                      }`}
                    >
                      {exam.difficulty}
                    </span>
                  </div>
                  <p className="mt-1.5 max-w-prose text-sm text-[#CBD5E1]">{exam.subtitle}</p>

                  <div className="spatial-subcard mt-4 flex flex-wrap gap-3 rounded-xl px-3 py-2 font-mono text-xs text-[#CBD5E1]">
                    <span className="inline-flex items-center gap-1 text-[#00F0FF]">
                      <Terminal className="h-3.5 w-3.5" /> {exam.modules.length} MODULES
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <FileCheck2 className="h-3.5 w-3.5 text-[#00FF9F]" /> {totalQ} QUESTIONS
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[#FCEE09]" /> {totalMin} MIN
                    </span>
                  </div>
                </div>

                <div className="mt-5 border-t border-white/10 pt-4">
                  <CyberButton
                    variant="primary"
                    className="w-full"
                    onClick={() => startExam(exam.id)}
                  >
                    <Play className="h-4 w-4" /> INITIATE SIMULATION
                  </CyberButton>
                </div>
              </div>
            </CyberPanel>
          );
        })}
      </div>

      {/* Past Attempts History */}
      <CyberPanel accent="cyan" label="COMPLETED SIMULATION LOGS">
        {state.examAttempts.length === 0 ? (
          <div className="p-6 text-center font-mono text-xs text-[#CBD5E1]">
            No completed simulations yet. Launch an exam above to calibrate your SAT score!
          </div>
        ) : (
          <div className="space-y-2.5 p-4">
            {state.examAttempts.map((att) => (
              <div
                key={att.id}
                className="spatial-subcard flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5"
              >
                <div className="min-w-0">
                  <div className="hud-label text-sm font-bold text-white">{att.examTitle}</div>
                  <div className="mt-0.5 font-mono text-xs text-[#CBD5E1]">
                    {new Date(att.completedAt).toLocaleString('en-US')} • RW {att.rwScaled} | MATH{' '}
                    {att.mathScaled}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="hud-display text-xl font-extrabold tabular-nums text-[#FCEE09]">
                    {att.totalScaled}
                  </span>
                  <CyberButton
                    size="md"
                    variant="cyan"
                    onClick={() => setViewingAttempt(att)}
                  >
                    REPORT
                  </CyberButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </CyberPanel>
    </div>
  );
}
