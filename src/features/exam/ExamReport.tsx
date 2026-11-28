import { useState } from 'react';
import { AlertOctagon, ArrowLeft, CheckCircle2, ChevronDown, ChevronUp, XCircle } from 'lucide-react';
import type { ExamAttempt, MockExam, Question } from '../../types/sat';
import { isAnswerCorrect } from '../../lib/scoring';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { CyberButton } from '../../components/ui/CyberButton';
import { MathText } from '../../components/ui/MathText';
import { ChoiceBreakdown } from '../../components/ui/ChoiceBreakdown';

interface ExamReportProps {
  attempt: ExamAttempt;
  exam: MockExam | undefined;
  questionsById: Map<string, Question>;
  onBack: () => void;
  onGoGlitchLog: () => void;
}

export function ExamReport({
  attempt,
  exam,
  questionsById,
  onBack,
  onGoGlitchLog,
}: ExamReportProps) {
  const [expandedCorrectIds, setExpandedCorrectIds] = useState<Record<string, boolean>>({});
  const toggleBreakdown = (qId: string) => {
    setExpandedCorrectIds((prev) => ({ ...prev, [qId]: !prev[qId] }));
  };
  const orderedIds = exam
    ? exam.modules.flatMap((m) => m.questionIds)
    : Object.keys(attempt.answers);

  const wrongCount = orderedIds.filter((id) => {
    const q = questionsById.get(id);
    return q && !isAnswerCorrect(q, attempt.answers[id]);
  }).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <div className="font-mono text-xs text-[#00FF9F]">// SIMULATION TELEMETRY REPORT</div>
          <h1 className="hud-display mt-1 text-2xl font-extrabold text-white">
            {attempt.examTitle}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {wrongCount > 0 && (
            <CyberButton variant="crimson" onClick={onGoGlitchLog}>
              <AlertOctagon className="h-4 w-4" />
              INSPECT {wrongCount} GLITCHES
            </CyberButton>
          )}
          <CyberButton variant="cyan" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" /> EXAM LOBBY
          </CyberButton>
        </div>
      </div>

      {/* Score Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <CyberPanel accent="yellow" label="TOTAL SAT SCORE">
          <div className="p-4">
            <div className="hud-display text-4xl font-extrabold tabular-nums text-[#FCEE09]">
              {attempt.totalScaled}
            </div>
            <p className="mt-1 font-mono text-xs text-[#CBD5E1]">
              +{attempt.xpEarned} XP EARNED • {Math.round(attempt.durationSeconds / 60)}m ELAPSED
            </p>
          </div>
        </CyberPanel>

        <CyberPanel accent="cyan" label="READING & WRITING">
          <div className="p-4">
            <div className="hud-display text-3xl font-extrabold tabular-nums text-[#00F0FF]">
              {attempt.rwScaled}
            </div>
            <p className="mt-1 font-mono text-xs text-[#CBD5E1]">
              RAW: {attempt.rwRaw} / {attempt.rwTotal} CORRECT
            </p>
          </div>
        </CyberPanel>

        <CyberPanel accent="green" label="MATH">
          <div className="p-4">
            <div className="hud-display text-3xl font-extrabold tabular-nums text-[#00FF9F]">
              {attempt.mathScaled}
            </div>
            <p className="mt-1 font-mono text-xs text-[#CBD5E1]">
              RAW: {attempt.mathRaw} / {attempt.mathTotal} CORRECT
            </p>
          </div>
        </CyberPanel>
      </div>

      {/* Per-Question Breakdown (unblurred wrapper avoids nesting ChoiceBreakdown blur inside CyberPanel) */}
      <div aria-label="Detailed answer matrix" className="space-y-4">
        <div className="spatial-glass relative flex items-center justify-between overflow-hidden rounded-2xl border-[#00F0FF]/25 px-4 py-3">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-4 left-4 h-px bg-gradient-to-r from-transparent via-[#00F0FF]/45 to-transparent"
          />
          <span className="hud-label text-[11px] font-bold tracking-widest text-[#00F0FF]">
            DETAILED ANSWER MATRIX
          </span>
          <span className="font-mono text-xs text-[#CBD5E1]">
            {orderedIds.length} ITEMS
          </span>
        </div>

        <div className="space-y-4">
          {orderedIds.map((qId, idx) => {
            const q = questionsById.get(qId);
            if (!q) return null;
            const userAns = attempt.answers[qId] || 'BLANK';
            const ok = isAnswerCorrect(q, attempt.answers[qId]);
            return (
              <div key={qId} className="space-y-2.5">
                <CyberPanel
                  focusSurface
                  accent={ok ? 'green' : 'crimson'}
                  label={`#${idx + 1} • ${q.section} • ${q.domain}`}
                  rightSlot={
                    <div className="flex items-center gap-2 font-mono text-xs">
                      {ok ? (
                        <CheckCircle2 className="h-4 w-4 text-[#00FF9F]" />
                      ) : (
                        <XCircle className="h-4 w-4 text-[#FF4D79]" />
                      )}
                      <span className="text-[#CBD5E1]">YOURS:</span>
                      <span className={ok ? 'font-bold text-[#00FF9F]' : 'font-bold text-[#FF4D79]'}>
                        {userAns}
                      </span>
                      <span className="text-[#64748B]">|</span>
                      <span className="text-[#CBD5E1]">KEY:</span>
                      <span className="font-bold text-[#FCEE09]">{q.answer}</span>
                    </div>
                  }
                >
                  <div className="space-y-3 p-4">
                    <MathText text={q.prompt} className="max-w-prose text-sm leading-relaxed text-[#F8FAFC]" />
                    <div className="spatial-subcard rounded-r-xl border-l-2 border-l-[#00F0FF]/70 px-3.5 py-2.5 text-xs text-[#E2E8F0]">
                      <MathText text={q.explanation} className="max-w-prose" />
                    </div>
                  </div>
                </CyberPanel>

                {q.format === 'MCQ' && (
                  ok ? (
                    <div className="space-y-2">
                      <CyberButton
                        size="sm"
                        variant="ghost"
                        aria-expanded={Boolean(expandedCorrectIds[qId])}
                        onClick={() => toggleBreakdown(qId)}
                      >
                        {expandedCorrectIds[qId] ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" /> HIDE CHOICE ANALYSIS
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" /> VIEW CHOICE ANALYSIS
                          </>
                        )}
                      </CyberButton>
                      {expandedCorrectIds[qId] && (
                        <ChoiceBreakdown
                          question={q}
                          selectedChoiceId={attempt.answers[qId]}
                          compact
                        />
                      )}
                    </div>
                  ) : (
                    <ChoiceBreakdown
                      question={q}
                      selectedChoiceId={attempt.answers[qId]}
                      compact
                    />
                  )
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
