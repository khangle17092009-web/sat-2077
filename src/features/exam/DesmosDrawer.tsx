import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { Calculator, Cpu, Globe, Maximize2, X } from 'lucide-react';
import { CyberButton } from '../../components/ui/CyberButton';
import { SPRING_UI, TAP_SCALE } from '../../lib/motion';

interface DesmosDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

type SizePreset = 'S' | 'M' | 'L';

interface Position {
  x: number;
  y: number;
}

interface Dimensions {
  width: number;
  height: number;
}

const MARGIN_X = 8;
const MARGIN_Y = 16;
const PILL_MAX_WIDTH = 280;
const DEFAULT_PILL_HEIGHT = 58;

const PRESET_DIMENSIONS: Record<SizePreset, Dimensions> = {
  S: { width: 340, height: 400 },
  M: { width: 460, height: 520 },
  L: { width: 640, height: 660 },
};

const SIZE_LABELS: Record<SizePreset, string> = {
  S: 'Small calculator size',
  M: 'Medium calculator size',
  L: 'Large calculator size',
};

function getViewportSize(): { vw: number; vh: number } {
  if (typeof window === 'undefined') {
    return { vw: 1280, vh: 800 };
  }
  return { vw: window.innerWidth, vh: window.innerHeight };
}

function clampDimensions(target: Dimensions, vw: number, vh: number): Dimensions {
  const maxW = Math.max(Math.min(260, vw - MARGIN_X * 2), vw - MARGIN_X * 2);
  const maxH = Math.max(Math.min(240, vh - MARGIN_Y * 2), vh - MARGIN_Y * 2);
  return {
    width: Math.max(1, Math.min(target.width, maxW)),
    height: Math.max(1, Math.min(target.height, maxH)),
  };
}

function clampPosition(pos: Position, width: number, height: number, vw: number, vh: number): Position {
  const maxX = Math.max(MARGIN_X, vw - width - MARGIN_X);
  const maxY = Math.max(MARGIN_Y, vh - height - MARGIN_Y);
  return {
    x: Math.min(Math.max(MARGIN_X, pos.x), maxX),
    y: Math.min(Math.max(MARGIN_Y, pos.y), maxY),
  };
}

function getNavSafeTop(): number {
  if (typeof window === 'undefined') return 84;
  if (typeof document !== 'undefined') {
    const candidates = [
      document.querySelector('header.spatial-glass'),
      document.querySelector('nav[aria-label="Primary game menu"]'),
    ];
    for (const el of candidates) {
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.height > 0 && rect.bottom > 0 && rect.bottom < window.innerHeight * 0.45) {
        return Math.ceil(rect.bottom) + 8;
      }
    }
  }
  return window.innerWidth < 768 ? 172 : 84;
}

function getInitialRect(preset: SizePreset): { pos: Position; dims: Dimensions } {
  const { vw, vh } = getViewportSize();
  const dims = clampDimensions(PRESET_DIMENSIONS[preset], vw, vh);
  const desiredPos = {
    x: vw - dims.width - 16,
    y: getNavSafeTop(),
  };
  return {
    dims,
    pos: clampPosition(desiredPos, dims.width, dims.height, vw, vh),
  };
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

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
}

interface ResizeState {
  pointerId: number;
  startX: number;
  startY: number;
  originW: number;
  originH: number;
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

  const [sizePreset, setSizePreset] = useState<SizePreset>('M');
  const [customSize, setCustomSize] = useState<Dimensions | null>(null);
  const [isMinimized, setIsMinimized] = useState(false);
  const [viewport, setViewport] = useState(getViewportSize);
  const [pos, setPos] = useState<Position>(() => getInitialRect('M').pos);
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

  const asideRef = useRef<HTMLElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const resizeRef = useRef<HTMLButtonElement | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const resizeStateRef = useRef<ResizeState | null>(null);
  const hasUserDraggedRef = useRef(false);

  const expandedDims = clampDimensions(
    customSize ?? PRESET_DIMENSIONS[sizePreset],
    viewport.vw,
    viewport.vh
  );
  const pillWidth = Math.max(1, Math.min(PILL_MAX_WIDTH, viewport.vw - MARGIN_X * 2));
  const activeWidth = isMinimized ? pillWidth : expandedDims.width;
  const activeHeight = isMinimized
    ? asideRef.current?.offsetHeight || DEFAULT_PILL_HEIGHT
    : expandedDims.height;

  const clampedPos = clampPosition(pos, activeWidth, activeHeight, viewport.vw, viewport.vh);

  const syncViewportAndClamp = useCallback(() => {
    const nextVp = getViewportSize();
    setViewport(nextVp);
    setCustomSize((prevCustom) => {
      if (!prevCustom) return null;
      return clampDimensions(prevCustom, nextVp.vw, nextVp.vh);
    });
    setPos((prevPos) => {
      const nextExpanded = clampDimensions(
        customSize ?? PRESET_DIMENSIONS[sizePreset],
        nextVp.vw,
        nextVp.vh
      );
      const nextW = isMinimized
        ? Math.max(1, Math.min(PILL_MAX_WIDTH, nextVp.vw - MARGIN_X * 2))
        : nextExpanded.width;
      const nextH = isMinimized
        ? asideRef.current?.offsetHeight || DEFAULT_PILL_HEIGHT
        : nextExpanded.height;
      const maxY = Math.max(MARGIN_Y, nextVp.vh - nextH - MARGIN_Y);
      const safeTop = getNavSafeTop();
      const targetPos = !hasUserDraggedRef.current
        ? { x: prevPos.x, y: Math.max(prevPos.y, Math.min(safeTop, maxY)) }
        : prevPos;
      return clampPosition(targetPos, nextW, nextH, nextVp.vw, nextVp.vh);
    });
  }, [customSize, isMinimized, sizePreset]);

  useEffect(() => {
    window.addEventListener('resize', syncViewportAndClamp);
    window.addEventListener('orientationchange', syncViewportAndClamp);
    return () => {
      window.removeEventListener('resize', syncViewportAndClamp);
      window.removeEventListener('orientationchange', syncViewportAndClamp);
    };
  }, [syncViewportAndClamp]);

  const handleSelectPreset = (preset: SizePreset) => {
    const nextVp = getViewportSize();
    const nextDims = clampDimensions(PRESET_DIMENSIONS[preset], nextVp.vw, nextVp.vh);
    setViewport(nextVp);
    setSizePreset(preset);
    setCustomSize(null);
    setPos((prev) => {
      const maxY = Math.max(MARGIN_Y, nextVp.vh - nextDims.height - MARGIN_Y);
      const safeTop = getNavSafeTop();
      const targetPos = !hasUserDraggedRef.current
        ? { x: prev.x, y: Math.max(prev.y, Math.min(safeTop, maxY)) }
        : prev;
      return clampPosition(targetPos, nextDims.width, nextDims.height, nextVp.vw, nextVp.vh);
    });
  };

  const handleToggleMinimize = (nextMinimized: boolean) => {
    const nextVp = getViewportSize();
    const nextExpanded = clampDimensions(
      customSize ?? PRESET_DIMENSIONS[sizePreset],
      nextVp.vw,
      nextVp.vh
    );
    const nextW = nextMinimized
      ? Math.max(1, Math.min(PILL_MAX_WIDTH, nextVp.vw - MARGIN_X * 2))
      : nextExpanded.width;
    const nextH = nextMinimized ? DEFAULT_PILL_HEIGHT : nextExpanded.height;
    setViewport(nextVp);
    setIsMinimized(nextMinimized);
    setPos((prev) => {
      const maxY = Math.max(MARGIN_Y, nextVp.vh - nextH - MARGIN_Y);
      const safeTop = getNavSafeTop();
      let targetPos = prev;
      if (nextMinimized && (!hasUserDraggedRef.current || prev.y < safeTop)) {
        targetPos = { x: prev.x, y: Math.max(prev.y, Math.min(safeTop, maxY)) };
      } else if (!nextMinimized && !hasUserDraggedRef.current) {
        targetPos = { x: prev.x, y: Math.max(prev.y, Math.min(safeTop, maxY)) };
      }
      return clampPosition(targetPos, nextW, nextH, nextVp.vw, nextVp.vh);
    });
  };

  const updateDragPosition = useCallback(
    (clientX: number, clientY: number) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const nextVp = getViewportSize();
      const nextExpanded = clampDimensions(
        customSize ?? PRESET_DIMENSIONS[sizePreset],
        nextVp.vw,
        nextVp.vh
      );
      const w = isMinimized
        ? Math.max(1, Math.min(PILL_MAX_WIDTH, nextVp.vw - MARGIN_X * 2))
        : nextExpanded.width;
      const h = isMinimized
        ? asideRef.current?.offsetHeight || DEFAULT_PILL_HEIGHT
        : nextExpanded.height;
      const dx = clientX - drag.startX;
      const dy = clientY - drag.startY;
      if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) {
        hasUserDraggedRef.current = true;
      }
      setPos(clampPosition({ x: drag.originX + dx, y: drag.originY + dy }, w, h, nextVp.vw, nextVp.vh));
    },
    [customSize, isMinimized, sizePreset]
  );

  const endDrag = useCallback((pointerId?: number) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    if (pointerId !== undefined && drag.pointerId !== pointerId) return;
    try {
      if (headerRef.current?.hasPointerCapture(drag.pointerId)) {
        headerRef.current.releasePointerCapture(drag.pointerId);
      }
    } catch {
      // Ignore synthetic pointer capture cleanup errors
    }
    dragStateRef.current = null;
    setIsDragging(false);
  }, []);

  const updateResizeDimensions = useCallback(
    (clientX: number, clientY: number) => {
      const resize = resizeStateRef.current;
      if (!resize) return;
      const nextVp = getViewportSize();
      const minW = Math.min(300, Math.max(220, nextVp.vw - MARGIN_X * 2));
      const minH = Math.min(320, Math.max(240, nextVp.vh - MARGIN_Y * 2));
      const maxW = Math.max(minW, nextVp.vw - clampedPos.x - MARGIN_X);
      const maxH = Math.max(minH, nextVp.vh - clampedPos.y - MARGIN_Y);
      const nextW = Math.min(Math.max(minW, resize.originW + (clientX - resize.startX)), maxW);
      const nextH = Math.min(Math.max(minH, resize.originH + (clientY - resize.startY)), maxH);
      setCustomSize({ width: Math.round(nextW), height: Math.round(nextH) });
    },
    [clampedPos.x, clampedPos.y]
  );

  const endResize = useCallback((pointerId?: number) => {
    const resize = resizeStateRef.current;
    if (!resize) return;
    if (pointerId !== undefined && resize.pointerId !== pointerId) return;
    try {
      if (resizeRef.current?.hasPointerCapture(resize.pointerId)) {
        resizeRef.current.releasePointerCapture(resize.pointerId);
      }
    } catch {
      // Ignore synthetic pointer capture cleanup errors
    }
    resizeStateRef.current = null;
    setIsResizing(false);
  }, []);

  useEffect(() => {
    if (!isDragging) return;
    const onWindowMove = (e: PointerEvent) => {
      if (dragStateRef.current?.pointerId === e.pointerId) {
        updateDragPosition(e.clientX, e.clientY);
      }
    };
    const onWindowUp = (e: PointerEvent) => endDrag(e.pointerId);
    window.addEventListener('pointermove', onWindowMove);
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
    return () => {
      window.removeEventListener('pointermove', onWindowMove);
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowUp);
    };
  }, [endDrag, isDragging, updateDragPosition]);

  useEffect(() => {
    if (!isResizing) return;
    const onWindowMove = (e: PointerEvent) => {
      if (resizeStateRef.current?.pointerId === e.pointerId) {
        updateResizeDimensions(e.clientX, e.clientY);
      }
    };
    const onWindowUp = (e: PointerEvent) => endResize(e.pointerId);
    window.addEventListener('pointermove', onWindowMove);
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
    return () => {
      window.removeEventListener('pointermove', onWindowMove);
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowUp);
    };
  }, [endResize, isResizing, updateResizeDimensions]);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea, [data-no-drag]')) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Fallback to window pointer listeners
    }
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: clampedPos.x,
      originY: clampedPos.y,
    };
    setIsDragging(true);
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      updateDragPosition(e.clientX, e.clientY);
    }
  };

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    endDrag(e.pointerId);
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Fallback to window pointer listeners
    }
    resizeStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originW: expandedDims.width,
      originH: expandedDims.height,
    };
    setIsResizing(true);
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (resizeStateRef.current?.pointerId === e.pointerId) {
      updateResizeDimensions(e.clientX, e.clientY);
    }
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    endResize(e.pointerId);
  };

  const showFullTitle = !isMinimized && expandedDims.width >= 420;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden pointer-events-none">
      <motion.aside
        ref={asideRef}
        role="dialog"
        aria-modal="false"
        aria-label="Graphing and Scientific Calculator"
        initial={prefersReduced ? false : { opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={
          prefersReduced
            ? { opacity: 0, transition: { duration: 0.08 } }
            : { opacity: 0, scale: 0.96, transition: { duration: 0.14 } }
        }
        transition={prefersReduced ? { duration: 0.12 } : SPRING_UI}
        style={{
          left: clampedPos.x,
          top: clampedPos.y,
          width: activeWidth,
          height: isMinimized ? 'auto' : expandedDims.height,
        }}
        className={`spatial-glass fixed flex flex-col overflow-hidden rounded-2xl border border-[#00F0FF]/40 ${pointerClass}`}
      >
        {/* Crisp 1px VisionOS top specular hairline */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 right-4 left-4 h-px bg-gradient-to-r from-transparent via-[#00F0FF]/50 to-transparent"
        />

        <header
          ref={headerRef}
          onPointerDown={handleHeaderPointerDown}
          onPointerMove={handleHeaderPointerMove}
          onPointerUp={handleHeaderPointerUp}
          onPointerCancel={handleHeaderPointerUp}
          className={`touch-none select-none flex shrink-0 items-center justify-between gap-2 bg-white/[0.03] px-3 py-1 ${
            isMinimized ? 'min-h-[48px]' : 'border-b border-white/10'
          } ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <Calculator className="h-4 w-4 shrink-0 text-[#FCEE09]" />
            <span className="hud-label truncate text-xs font-bold text-[#FCEE09]">
              {showFullTitle ? 'BLUEBOOK // DESMOS' : 'DESMOS'}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {isMinimized ? (
              <motion.button
                type="button"
                aria-label="Restore calculator"
                whileTap={prefersReduced ? undefined : TAP_SCALE}
                transition={SPRING_UI}
                onClick={() => handleToggleMinimize(false)}
                className="spatial-subcard touch-manipulation inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#00F0FF] transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
              >
                <Maximize2 className="h-4 w-4" />
              </motion.button>
            ) : (
              <motion.button
                type="button"
                aria-label="Minimize calculator"
                whileTap={prefersReduced ? undefined : TAP_SCALE}
                transition={SPRING_UI}
                onClick={() => handleToggleMinimize(true)}
                className="spatial-subcard touch-manipulation inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl font-mono text-base font-bold leading-none text-[#CBD5E1] transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
              >
                <span className="-translate-y-1">_</span>
              </motion.button>
            )}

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
          </div>
        </header>

        <div className={isMinimized ? 'hidden' : 'relative flex min-h-0 flex-1 flex-col overflow-hidden'}>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-white/10 bg-white/[0.02] px-2.5 py-1.5">
            <div className="flex min-w-0 items-center gap-1">
              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : TAP_SCALE}
                transition={SPRING_UI}
                onClick={() => setMode('DESMOS')}
                className={`touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-2 py-1.5 font-mono text-[11px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                  mode === 'DESMOS'
                    ? 'border-[#00F0FF] bg-[#00F0FF]/15 text-[#00F0FF]'
                    : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                }`}
              >
                <Globe className="h-3.5 w-3.5 shrink-0" />
                <span>GRAPHING</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : TAP_SCALE}
                transition={SPRING_UI}
                onClick={() => setMode('LOCAL')}
                className={`touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-2 py-1.5 font-mono text-[11px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                  mode === 'LOCAL'
                    ? 'border-[#FCEE09] bg-[#FCEE09]/15 text-[#FCEE09]'
                    : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                }`}
              >
                <Cpu className="h-3.5 w-3.5 shrink-0" />
                <span>SCIENTIFIC</span>
              </motion.button>
            </div>

            <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Calculator size presets">
              {(['S', 'M', 'L'] as const).map((preset) => {
                const isActive = customSize === null && sizePreset === preset;
                return (
                  <motion.button
                    key={preset}
                    type="button"
                    aria-label={SIZE_LABELS[preset]}
                    aria-pressed={isActive}
                    whileTap={prefersReduced ? undefined : TAP_SCALE}
                    transition={SPRING_UI}
                    onClick={() => handleSelectPreset(preset)}
                    className={`touch-manipulation inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                      isActive
                        ? 'border-[#00F0FF] bg-[#00F0FF]/15 text-[#00F0FF]'
                        : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                    }`}
                  >
                    {preset}
                  </motion.button>
                );
              })}
            </div>
          </div>

          <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden p-2">
            {(isDragging || isResizing) && (
              <div
                aria-hidden="true"
                className={`absolute inset-0 z-20 ${isResizing ? 'cursor-nwse-resize' : 'cursor-grabbing'}`}
              />
            )}

            <div className={mode === 'DESMOS' ? 'flex min-h-0 flex-1 flex-col gap-2' : 'hidden'}>
              <iframe
                title="Desmos Digital SAT Graphing Calculator"
                src="https://www.desmos.com/testing/cb-digital-sat/graphing"
                className={`min-h-[160px] w-full flex-1 rounded-xl border border-[#00F0FF]/35 bg-white ${
                  isDragging || isResizing ? 'pointer-events-none' : ''
                }`}
              />
              <p className="shrink-0 font-mono text-[11px] text-[#CBD5E1]">
                Official College Board Desmos Testing Calculator. Switch to Scientific if offline.
              </p>
            </div>

            <div className={mode === 'LOCAL' ? 'space-y-1.5' : 'hidden'}>
              <div className="spatial-subcard rounded-xl border-[#00F0FF]/40 px-3 py-1.5 font-mono">
                <label htmlFor="cyber-calc-input" className="block text-[10px] leading-none text-[#00F0FF]">
                  EXPRESSION
                </label>
                <input
                  id="cyber-calc-input"
                  value={expr}
                  onChange={(e) => setExpr(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') compute();
                  }}
                  className="mt-0.5 w-full bg-transparent text-base leading-snug text-white focus:outline-none"
                />
                <div className="mt-1 border-t border-white/10 pt-1 text-right text-xl font-bold leading-snug tabular-nums text-[#FCEE09]">
                  = {result}
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1.5 font-mono text-sm">
                {[
                  '7', '8', '9', '/',
                  '4', '5', '6', '*',
                  '1', '2', '3', '-',
                  '0', '.', '(', '+',
                  ')', '^', 'sqrt(', 'π',
                ].map((btn) => (
                  <CyberButton
                    key={btn}
                    size="sm"
                    variant="ghost"
                    className="px-2 py-1 text-sm"
                    onClick={() => append(btn)}
                  >
                    {btn}
                  </CyberButton>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <CyberButton
                  size="sm"
                  variant="crimson"
                  className="px-3 py-1"
                  onClick={() => {
                    setExpr('');
                    setResult('0');
                  }}
                >
                  CLEAR
                </CyberButton>
                <CyberButton size="sm" variant="primary" className="px-3 py-1" onClick={compute}>
                  EVALUATE (=)
                </CyberButton>
              </div>
            </div>
          </div>

          <button
            ref={resizeRef}
            type="button"
            data-no-drag="true"
            aria-label="Resize calculator"
            onPointerDown={handleResizePointerDown}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerUp}
            onPointerCancel={handleResizePointerUp}
            className="touch-none select-none cursor-nwse-resize absolute right-0.5 bottom-0.5 z-30 flex h-6 w-6 items-end justify-end p-1 text-[#00F0FF]/60 transition-colors hover:text-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M9 1L1 9M9 5L5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </motion.aside>
    </div>
  );
}
