import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, Sparkles, XCircle } from 'lucide-react';
import type { Question } from '../../types/sat';
import { isAnswerCorrect } from '../../lib/scoring';
import { SPRING_UI } from '../../lib/motion';
import { MathText } from './MathText';

interface ChoiceBreakdownProps {
  question: Question;
  selectedChoiceId?: string;
  compact?: boolean;
}

export function ChoiceBreakdown({
  question,
  selectedChoiceId,
  compact = false,
}: ChoiceBreakdownProps) {
  const prefersReduced = useReducedMotion();

  if (question.format !== 'MCQ' || !question.choices || question.choices.length === 0) {
    return null;
  }

  const normalizedPick = selectedChoiceId?.trim().toUpperCase();
  const hasDetailedFields = question.choices.some((c) => c.meaning || c.rationale);

  return (
    <motion.div
      initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={prefersReduced ? { duration: 0 } : SPRING_UI}
      className={`spatial-glass-focus rounded-2xl border-[#00F0FF]/30 ${compact ? 'p-3' : 'p-4'}`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div className="flex items-center gap-2 font-mono text-[11px] font-bold tracking-wider text-[#00F0FF]">
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>CHOICE ANALYSIS • MEANING &amp; RATIONALE</span>
        </div>
        <span className="rounded-md border border-[#00FF9F]/45 bg-[#00FF9F]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#00FF9F]">
          KEY: {question.answer}
        </span>
      </div>

      <div className={compact ? 'space-y-2' : 'space-y-2.5'}>
        {question.choices.map((c) => {
          const isRight = isAnswerCorrect(question, c.id);
          const isUserPick = normalizedPick === c.id;
          const isWrongPick = isUserPick && !isRight;

          const cardStyle = isRight
            ? 'border-[#00FF9F]/55 bg-[#00FF9F]/[0.08]'
            : isWrongPick
            ? 'border-[#FF003C]/60 bg-[#FF003C]/[0.10]'
            : 'spatial-subcard';

          const badgeLabel = isRight
            ? isUserPick
              ? 'YOUR PICK • CORRECT'
              : 'CORRECT KEY'
            : isUserPick
            ? 'YOUR PICK • INCORRECT'
            : 'INCORRECT';

          const badgeClass = isRight
            ? 'border-[#00FF9F]/50 bg-[#00FF9F]/15 text-[#00FF9F]'
            : isWrongPick
            ? 'border-[#FF003C]/60 bg-[#FF003C]/20 text-[#FF6B8B]'
            : 'border-white/15 bg-white/5 text-[#CBD5E1]';

          return (
            <div key={c.id} className={`rounded-xl border ${cardStyle} ${compact ? 'p-2.5' : 'p-3'}`}>
              {/* Choice Title + Status Badge */}
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border font-mono text-[11px] font-bold ${
                      isRight
                        ? 'border-[#00FF9F]/60 bg-[#00FF9F]/15 text-[#00FF9F]'
                        : isWrongPick
                        ? 'border-[#FF003C]/60 bg-[#FF003C]/15 text-[#FF6B8B]'
                        : 'border-white/20 bg-white/5 text-[#E2E8F0]'
                    }`}
                  >
                    {c.id}
                  </span>
                  <div className="min-w-0 flex-1 text-sm font-medium text-[#F8FAFC]">
                    <MathText text={c.text} />
                  </div>
                </div>

                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold ${badgeClass}`}
                >
                  {isRight ? (
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                  ) : (
                    <XCircle className="h-3 w-3 shrink-0" />
                  )}
                  {badgeLabel}
                </span>
              </div>

              {/* Meaning + Rationale */}
              {(c.meaning || c.rationale) && (
                <div className="mt-2.5 space-y-1.5 border-t border-white/10 pt-2">
                  {c.meaning && (
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-2">
                      <span className="inline-block w-fit shrink-0 rounded border border-[#00F0FF]/40 bg-[#00F0FF]/12 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#00F0FF]">
                        MEANING
                      </span>
                      <div className="min-w-0 flex-1 text-xs leading-relaxed text-[#E2E8F0]">
                        <MathText text={c.meaning} />
                      </div>
                    </div>
                  )}

                  {c.rationale && (
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-2">
                      <span
                        className={`inline-block w-fit shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider ${
                          isRight
                            ? 'border-[#00FF9F]/40 bg-[#00FF9F]/12 text-[#00FF9F]'
                            : 'border-[#FF003C]/45 bg-[#FF003C]/12 text-[#FF6B8B]'
                        }`}
                      >
                        {isRight ? 'WHY RIGHT' : 'WHY WRONG'}
                      </span>
                      <div className="min-w-0 flex-1 text-xs leading-relaxed text-[#E2E8F0]">
                        <MathText text={c.rationale} />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!hasDetailedFields && (
        <p className="mt-2.5 font-mono text-[11px] text-[#CBD5E1]">
          Custom imported question without per-choice metadata — refer to summary explanation above.
        </p>
      )}
    </motion.div>
  );
}
