import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { BookOpen, X } from 'lucide-react';
import { MathText } from '../../components/ui/MathText';
import { SPRING_UI, TAP_SCALE } from '../../lib/motion';

interface ReferenceSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const FORMULA_CARDS = [
  { title: 'Circle', tex: '$A = \\pi r^2 \\quad C = 2\\pi r$' },
  { title: 'Rectangle', tex: '$A = \\ell w$' },
  { title: 'Triangle', tex: '$A = \\frac{1}{2}bh$' },
  { title: 'Pythagorean Theorem', tex: '$c^2 = a^2 + b^2$' },
  { title: 'Special Right (30-60-90)', tex: '$x : x\\sqrt{3} : 2x$' },
  { title: 'Special Right (45-45-90)', tex: '$s : s : s\\sqrt{2}$' },
  { title: 'Rectangular Prism', tex: '$V = \\ell w h$' },
  { title: 'Cylinder', tex: '$V = \\pi r^2 h$' },
  { title: 'Sphere', tex: '$V = \\frac{4}{3}\\pi r^3$' },
  { title: 'Cone', tex: '$V = \\frac{1}{3}\\pi r^2 h$' },
  { title: 'Pyramid', tex: '$V = \\frac{1}{3}\\ell w h$' },
];

export function ReferenceSheetModal({ isOpen, onClose }: ReferenceSheetModalProps) {
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const content = (
    <AnimatePresence>
      {isOpen && (
        <ReferenceOverlay
          key="reference-overlay"
          prefersReduced={Boolean(prefersReduced)}
          onClose={onClose}
        />
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}

function ReferenceOverlay({
  prefersReduced,
  onClose,
}: {
  prefersReduced: boolean;
  onClose: () => void;
}) {
  const isPresent = useIsPresent();
  const pointerClass = isPresent ? 'pointer-events-auto' : 'pointer-events-none';

  return (
    <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${pointerClass}`}>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={onClose}
        className={`fixed inset-0 bg-black/60 ${pointerClass}`}
      />
      <motion.div
        role="dialog"
        aria-label="SAT Math Reference Sheet"
        initial={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={
          prefersReduced
            ? { opacity: 0 }
            : { opacity: 0, scale: 0.96, y: 12 }
        }
        transition={prefersReduced ? { duration: 0.15 } : SPRING_UI}
        className={`spatial-glass relative z-10 flex max-h-[85dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-white/15 shadow-2xl ${pointerClass}`}
      >
        <header className="flex shrink-0 items-center justify-between border-b border-white/10 bg-white/[0.03] px-5 py-3">
          <div className="flex items-center gap-2 text-[#FCEE09]">
            <BookOpen className="h-4 w-4" />
            <span className="hud-label text-xs font-bold">
              BLUEBOOK // MATH REFERENCE SHEET
            </span>
          </div>
          <motion.button
            type="button"
            aria-label="Close reference sheet"
            whileTap={prefersReduced ? undefined : TAP_SCALE}
            transition={SPRING_UI}
            onClick={onClose}
            className="spatial-subcard touch-manipulation inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#CBD5E1] transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
          >
            <X className="h-4 w-4" />
          </motion.button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {FORMULA_CARDS.map((card) => (
              <div
                key={card.title}
                className="spatial-subcard min-w-0 overflow-x-auto rounded-xl p-3.5"
              >
                <div className="font-mono text-[11px] uppercase tracking-wider text-[#00F0FF]">
                  {card.title}
                </div>
                <MathText text={card.tex} className="mt-1 text-base text-white" />
              </div>
            ))}
          </div>

          <div className="space-y-1 border-t border-white/10 pt-3 font-mono text-xs text-[#CBD5E1]">
            <p>• The number of degrees of arc in a circle is 360.</p>
            <p>• The number of radians of arc in a circle is 2π.</p>
            <p>• The sum of the measures in degrees of the angles of a triangle is 180.</p>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
