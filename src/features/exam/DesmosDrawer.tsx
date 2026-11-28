import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { Calculator, Cpu, Globe, X } from 'lucide-react';
import { CyberButton } from '../../components/ui/CyberButton';
import { SPRING_UI, TAP_SCALE } from '../../lib/motion';

interface DesmosDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

function safeEvalExpression(expr: string): string {
  const cleaned = expr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/\^/g, '**')
    .replace(/π/g, 'Math.PI')
    .replace(/sqrt\(/g, 'Math.sqrt(')
    .replace(/sin\(/g, 'Math.sin(')
    .replace(/cos\(/g, 'Math.cos(')
    .replace(/tan\(/g, 'Math.tan(')
    .replace(/abs\(/g, 'Math.abs(');

  // Strict allowlist check before evaluation
  if (!/^[0-9+\-*/().,\sMathPIsqrtcointab]+$/.test(cleaned)) {
    return 'INVALID INPUT';
  }
  try {
    const fn = new Function(`"use strict"; return (${cleaned});`);
    const result = fn();
    if (typeof result !== 'number' || !Number.isFinite(result)) return 'ERR';
    return String(Number(result.toFixed(6)));
  } catch {
    return 'SYNTAX ERR';
  }
}

export function DesmosDrawer({ isOpen, onClose }: DesmosDrawerProps) {
  const prefersReduced = useReducedMotion();
  const [mode, setMode] = useState<'DESMOS' | 'LOCAL'>('DESMOS');
  const [expr, setExpr] = useState('2*(15+29)/4');
  const [result, setResult] = useState('22');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const append = (tok: string) => setExpr((p) => p + tok);

  const compute = () => {
    setResult(safeEvalExpression(expr));
  };

  const content = (
    <AnimatePresence>
      {isOpen && (
        <DesmosOverlay
          key="desmos-overlay"
          prefersReduced={Boolean(prefersReduced)}
          mode={mode}
          setMode={setMode}
          expr={expr}
          setExpr={setExpr}
          result={result}
          setResult={setResult}
          append={append}
          compute={compute}
          onClose={onClose}
        />
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}

interface DesmosOverlayProps {
  prefersReduced: boolean;
  mode: 'DESMOS' | 'LOCAL';
  setMode: (mode: 'DESMOS' | 'LOCAL') => void;
  expr: string;
  setExpr: (expr: string) => void;
  result: string;
  setResult: (result: string) => void;
  append: (tok: string) => void;
  compute: () => void;
  onClose: () => void;
}

function DesmosOverlay({
  prefersReduced,
  mode,
  setMode,
  expr,
  setExpr,
  result,
  setResult,
  append,
  compute,
  onClose,
}: DesmosOverlayProps) {
  const isPresent = useIsPresent();
  const pointerClass = isPresent ? 'pointer-events-auto' : 'pointer-events-none';

  return (
    <div className={`fixed inset-0 z-50 ${pointerClass}`}>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={onClose}
        className={`fixed inset-0 bg-black/55 ${pointerClass}`}
      />
      <motion.aside
        role="dialog"
        aria-label="Graphing and Scientific Calculator"
        initial={prefersReduced ? { opacity: 0 } : { x: '100%' }}
        animate={prefersReduced ? { opacity: 1 } : { x: 0 }}
        exit={prefersReduced ? { opacity: 0 } : { x: '100%' }}
        transition={prefersReduced ? { duration: 0.15 } : SPRING_UI}
        className={`spatial-glass fixed inset-y-0 right-0 z-10 flex w-full max-w-lg flex-col rounded-none border-l border-[#00F0FF]/45 shadow-2xl sm:rounded-l-2xl ${pointerClass}`}
      >
        <header className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-4 py-3">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-[#FCEE09]" />
            <span className="hud-label text-xs font-bold text-[#FCEE09]">
              BLUEBOOK // DESMOS CALCULATOR
            </span>
          </div>
          <motion.button
            type="button"
            aria-label="Close calculator"
            whileTap={prefersReduced ? undefined : TAP_SCALE}
            transition={SPRING_UI}
            onClick={onClose}
            className="spatial-subcard touch-manipulation inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#CBD5E1] transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
          >
            <X className="h-4 w-4" />
          </motion.button>
        </header>

        <div className="flex items-center gap-2 border-b border-white/10 bg-white/[0.02] px-4 py-2">
          <motion.button
            type="button"
            whileTap={prefersReduced ? undefined : TAP_SCALE}
            transition={SPRING_UI}
            onClick={() => setMode('DESMOS')}
            className={`touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-2 font-mono text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
              mode === 'DESMOS'
                ? 'border-[#00F0FF] bg-[#00F0FF]/15 text-[#00F0FF]'
                : 'spatial-subcard text-[#CBD5E1] hover:text-white'
            }`}
          >
            <Globe className="h-3.5 w-3.5" /> DESMOS GRAPHING
          </motion.button>
          <motion.button
            type="button"
            whileTap={prefersReduced ? undefined : TAP_SCALE}
            transition={SPRING_UI}
            onClick={() => setMode('LOCAL')}
            className={`touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-2 font-mono text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
              mode === 'LOCAL'
                ? 'border-[#FCEE09] bg-[#FCEE09]/15 text-[#FCEE09]'
                : 'spatial-subcard text-[#CBD5E1] hover:text-white'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" /> CYBER SCIENTIFIC
          </motion.button>
        </div>

        <div className="flex-1 overflow-auto p-3">
          {mode === 'DESMOS' ? (
            <div className="flex h-full flex-col gap-2">
              <iframe
                title="Desmos Digital SAT Graphing Calculator"
                src="https://www.desmos.com/testing/cb-digital-sat/graphing"
                className="h-full min-h-[340px] w-full rounded-xl border border-[#00F0FF]/35 bg-white"
              />
              <p className="font-mono text-[11px] text-[#CBD5E1]">
                Official College Board Desmos Testing Calculator. Switch to Cyber Scientific if offline.
              </p>
            </div>
          ) : (
            <div className="space-y-4 p-2">
              <div className="spatial-subcard rounded-xl border-[#00F0FF]/40 p-4 font-mono">
                <label htmlFor="cyber-calc-input" className="text-[10px] text-[#00F0FF]">
                  EXPRESSION
                </label>
                <input
                  id="cyber-calc-input"
                  value={expr}
                  onChange={(e) => setExpr(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') compute();
                  }}
                  className="mt-1 w-full bg-transparent text-lg text-white focus:outline-none"
                />
                <div className="mt-2 border-t border-white/10 pt-2 text-right text-2xl font-bold tabular-nums text-[#FCEE09]">
                  = {result}
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 font-mono text-sm">
                {[
                  '7', '8', '9', '/',
                  '4', '5', '6', '*',
                  '1', '2', '3', '-',
                  '0', '.', '(', '+',
                  ')', '^', 'sqrt(', 'π',
                ].map((btn) => (
                  <CyberButton key={btn} variant="ghost" onClick={() => append(btn)}>
                    {btn}
                  </CyberButton>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <CyberButton
                  variant="crimson"
                  onClick={() => {
                    setExpr('');
                    setResult('0');
                  }}
                >
                  CLEAR
                </CyberButton>
                <CyberButton variant="primary" onClick={compute}>
                  EVALUATE (=)
                </CyberButton>
              </div>
            </div>
          )}
        </div>
      </motion.aside>
    </div>
  );
}
