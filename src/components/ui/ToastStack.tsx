import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Sparkles, X, Zap } from 'lucide-react';
import { useApp } from '../../store/AppContext';
import { SPRING_UI, TAP_SCALE } from '../../lib/motion';

export function ToastStack() {
  const { toasts, dismissToast, route, activeExamId } = useApp();
  const prefersReduced = useReducedMotion();
  const inFocusedExam = route === 'SIMULATION' && Boolean(activeExamId);

  return (
    <div
      aria-live="polite"
      className={`pointer-events-none fixed right-4 left-4 z-[45] flex flex-col gap-2 sm:left-auto sm:w-full sm:max-w-sm ${
        inFocusedExam ? 'bottom-36 sm:bottom-24' : 'bottom-4'
      }`}
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const border =
            toast.tone === 'yellow'
              ? 'border-[#FCEE09]/55 text-[#FCEE09]'
              : toast.tone === 'green'
              ? 'border-[#00FF9F]/55 text-[#00FF9F]'
              : toast.tone === 'crimson'
              ? 'border-[#FF003C]/60 text-[#FF6B8B]'
              : 'border-[#00F0FF]/55 text-[#00F0FF]';

          const Icon =
            toast.tone === 'yellow'
              ? Sparkles
              : toast.tone === 'green'
              ? CheckCircle2
              : toast.tone === 'crimson'
              ? AlertTriangle
              : Zap;

          return (
            <motion.div
              key={toast.id}
              initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 16 }}
              animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 16 }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
              className={`spatial-glass pointer-events-auto flex items-center gap-3 rounded-xl px-3.5 py-2.5 ${border}`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="hud-label text-xs font-bold tracking-wider">{toast.title}</p>
                {toast.subtitle && (
                  <p className="mt-0.5 text-xs text-[#E2E8F0]">{toast.subtitle}</p>
                )}
              </div>
              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : TAP_SCALE}
                transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                aria-label="Dismiss notification"
                onClick={() => dismissToast(toast.id)}
                className="touch-manipulation -my-1 -mr-1.5 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[#CBD5E1] transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
              >
                <X className="h-4 w-4" />
              </motion.button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
