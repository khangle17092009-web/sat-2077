import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X } from 'lucide-react';
import { useApp } from '../../store/AppContext';

interface SelectionShardTriggerProps {
  defaultContext?: string;
  resetKey?: string | number;
  disabled?: boolean;
}

interface SelectionInfo {
  word: string;
  sourceContext: string;
  rect: DOMRect;
}

const VIEWPORT_INSET = 8;

function toElement(node: Node | null): Element | null {
  if (!node) return null;
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
}

function extractSourceContext(
  container: Element,
  selectedWord: string,
  fallback?: string
): string {
  const full = (container.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!full) {
    return (fallback ?? '').replace(/\s+/g, ' ').trim().slice(0, 240);
  }

  let idx = full.indexOf(selectedWord);
  if (idx === -1) {
    idx = full.toLowerCase().indexOf(selectedWord.toLowerCase());
  }

  if (idx === -1) {
    const base = (fallback || full).replace(/\s+/g, ' ').trim();
    return base.slice(0, 240);
  }

  let start = Math.max(0, idx - 100);
  let end = Math.min(full.length, idx + selectedWord.length + 140);

  if (start > 0) {
    const spaceAfter = full.indexOf(' ', start);
    if (spaceAfter !== -1 && spaceAfter < idx) {
      start = spaceAfter + 1;
    }
  }
  if (end < full.length) {
    const spaceBefore = full.lastIndexOf(' ', end);
    if (spaceBefore > idx + selectedWord.length) {
      end = spaceBefore;
    }
  }

  let snippet = full.slice(start, end).trim();
  if (start > 0) snippet = `…${snippet}`;
  if (end < full.length) snippet = `${snippet}…`;
  return snippet.slice(0, 240);
}

export function SelectionShardTrigger({
  defaultContext,
  resetKey,
  disabled = false,
}: SelectionShardTriggerProps) {
  const { saveStrangeWordInBackground } = useApp();
  const [selInfo, setSelInfo] = useState<SelectionInfo | null>(null);
  const pillRef = useRef<HTMLButtonElement | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');
  const debounceRef = useRef<number | null>(null);

  const evaluateSelection = useCallback(() => {
    if (disabled) {
      setSelInfo(null);
      return;
    }

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      setSelInfo(null);
      return;
    }

    const word = sel.toString().replace(/\s+/g, ' ').trim();
    if (word.length < 2 || word.length > 120) {
      setSelInfo(null);
      return;
    }

    const anchorEl = toElement(sel.anchorNode);
    const focusEl = toElement(sel.focusNode);
    if (
      anchorEl?.closest('input, textarea, [contenteditable="true"]') ||
      focusEl?.closest('input, textarea, [contenteditable="true"]')
    ) {
      setSelInfo(null);
      return;
    }

    const selectableRoot = anchorEl?.closest('[data-shard-selectable="true"]');
    const focusSelectable = focusEl?.closest('[data-shard-selectable="true"]');
    if (!selectableRoot || !focusSelectable) {
      setSelInfo(null);
      return;
    }

    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setSelInfo(null);
      return;
    }
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      setSelInfo(null);
      return;
    }

    setSelInfo({
      word,
      sourceContext: extractSourceContext(selectableRoot, word, defaultContext),
      rect,
    });
  }, [defaultContext, disabled]);

  useEffect(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setSelInfo(null);
  }, [resetKey, disabled]);

  useEffect(() => {
    const clearTimer = () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      lastPointerTypeRef.current = e.pointerType || 'mouse';
      if (e.target instanceof Node && pillRef.current?.contains(e.target)) {
        return;
      }
      // CRITICAL: Clear only React state; keep DOM Selection intact for ExamRunner.applyHighlight
      setSelInfo(null);
    };

    const handleSelectionChange = () => {
      clearTimer();
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        evaluateSelection();
      }, 50);
    };

    const handleImmediateEval = () => {
      clearTimer();
      evaluateSelection();
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('mouseup', handleImmediateEval);
    document.addEventListener('touchend', handleImmediateEval);
    document.addEventListener('keyup', handleImmediateEval);
    window.addEventListener('scroll', handleImmediateEval, true);
    window.addEventListener('resize', handleImmediateEval);

    return () => {
      clearTimer();
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('mouseup', handleImmediateEval);
      document.removeEventListener('touchend', handleImmediateEval);
      document.removeEventListener('keyup', handleImmediateEval);
      window.removeEventListener('scroll', handleImmediateEval, true);
      window.removeEventListener('resize', handleImmediateEval);
    };
  }, [evaluateSelection]);

  if (!selInfo || typeof document === 'undefined') {
    return null;
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pillW = pillRef.current?.offsetWidth || 148;
  const pillH = pillRef.current?.offsetHeight || 44;

  const isCoarse =
    lastPointerTypeRef.current === 'touch' ||
    Boolean(window.matchMedia?.('(pointer: coarse)').matches);

  const belowTop = selInfo.rect.bottom + 10;
  const aboveTop = selInfo.rect.top - pillH - 8;

  let preferredTop: number;
  if (isCoarse) {
    preferredTop =
      belowTop + pillH <= vh - VIEWPORT_INSET || aboveTop < VIEWPORT_INSET
        ? belowTop
        : aboveTop;
  } else {
    preferredTop =
      aboveTop >= VIEWPORT_INSET || belowTop + pillH > vh - VIEWPORT_INSET
        ? aboveTop
        : belowTop;
  }

  const left = Math.min(
    Math.max(VIEWPORT_INSET, selInfo.rect.left + selInfo.rect.width / 2 - pillW / 2),
    Math.max(VIEWPORT_INSET, vw - pillW - VIEWPORT_INSET)
  );
  const top = Math.min(
    Math.max(VIEWPORT_INSET, preferredTop),
    Math.max(VIEWPORT_INSET, vh - pillH - VIEWPORT_INSET)
  );

  return createPortal(
    <button
      ref={pillRef}
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        void saveStrangeWordInBackground(selInfo.word, selInfo.sourceContext);
        window.getSelection()?.removeAllRanges();
        setSelInfo(null);
      }}
      aria-label="Save selected term to active study set"
      style={{ left, top }}
      className="fixed z-50 touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#00F0FF]/75 bg-[#080A12]/95 px-3.5 py-2 font-mono text-xs font-bold tracking-wider text-[#00F0FF] shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-md transition-colors hover:border-[#FCEE09] hover:text-[#FCEE09] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
    >
      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>+ SAVE TERM</span>
    </button>,
    document.body
  );
}

interface QuickWordTriggerProps {
  sourceContext?: string;
  className?: string;
}

export function QuickWordTrigger({ sourceContext, className = '' }: QuickWordTriggerProps) {
  const { studySets, activeStudySetId, setActiveStudySetId, saveStrangeWordInBackground } =
    useApp();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState('');
  const [targetSetId, setTargetSetId] = useState(activeStudySetId);
  const [coords, setCoords] = useState<{ left: number; top: number; width: number }>({
    left: VIEWPORT_INSET,
    top: VIEWPORT_INSET,
    width: 340,
  });

  useEffect(() => {
    setTargetSetId(activeStudySetId);
  }, [activeStudySetId]);

  const resolvedTargetSetId = studySets.some((s) => s.id === targetSetId)
    ? targetSetId
    : activeStudySetId;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const updatePosition = useCallback(() => {
    const triggerRect = triggerRef.current?.getBoundingClientRect();
    if (!triggerRect) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const popW = Math.min(360, Math.max(220, vw - VIEWPORT_INSET * 2));
    const popH = popoverRef.current?.offsetHeight || 124;

    const preferredLeft = triggerRect.right - popW;
    const left = Math.min(
      Math.max(VIEWPORT_INSET, preferredLeft),
      Math.max(VIEWPORT_INSET, vw - popW - VIEWPORT_INSET)
    );

    const belowTop = triggerRect.bottom + 8;
    const aboveTop = triggerRect.top - popH - 8;
    const preferredTop =
      belowTop + popH <= vh - VIEWPORT_INSET || aboveTop < VIEWPORT_INSET
        ? belowTop
        : aboveTop;
    const top = Math.min(
      Math.max(VIEWPORT_INSET, preferredTop),
      Math.max(VIEWPORT_INSET, vh - popH - VIEWPORT_INSET)
    );

    setCoords({ left, top, width: popW });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = window.requestAnimationFrame(() => {
      updatePosition();
      inputRef.current?.focus();
    });

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);

    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = word.trim();
    if (!clean) return;
    const ctx = sourceContext?.replace(/\s+/g, ' ').trim().slice(0, 240);
    void saveStrangeWordInBackground(clean, ctx || undefined, resolvedTargetSetId);
    setWord('');
    setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`spatial-subcard touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 py-1.5 font-mono text-xs font-bold text-[#00F0FF] transition-colors hover:border-[#00F0FF]/60 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${className}`}
      >
        <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>+ QUICK WORD</span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Quick save vocabulary term"
            style={{ left: coords.left, top: coords.top, width: coords.width }}
            className="fixed z-50 max-w-[calc(100vw-16px)] rounded-2xl border border-[#00F0FF]/55 bg-[#080A12]/95 p-3 shadow-[0_16px_40px_rgba(0,0,0,0.72)] backdrop-blur-md"
          >
            <form onSubmit={handleSubmit} className="space-y-2">
              <select
                aria-label="Target study set"
                value={resolvedTargetSetId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setTargetSetId(nextId);
                  setActiveStudySetId(nextId);
                }}
                className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#05060C]/90 px-3 py-2 font-mono text-xs text-[#F8FAFC] focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
              >
                {studySets.map((s) => (
                  <option key={s.id} value={s.id} className="bg-[#0A0C16] text-[#F8FAFC]">
                    Set: {s.title} ({s.terms.length})
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2">
                <input
                  ref={inputRef}
                  type="text"
                  value={word}
                  onChange={(e) => setWord(e.target.value)}
                  aria-label="Quick word or phrase"
                  placeholder="Type English word or phrase..."
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/15 bg-[#05060C]/90 px-3 py-2 text-base text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none sm:text-sm"
                />
                <button
                  type="submit"
                  disabled={!word.trim()}
                  className="touch-manipulation min-h-[44px] shrink-0 rounded-xl border border-[#FCEE09]/70 bg-[#FCEE09]/15 px-3 py-2 font-mono text-xs font-bold text-[#FCEE09] transition-colors hover:bg-[#FCEE09]/25 disabled:pointer-events-none disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                >
                  SAVE
                </button>
                <button
                  type="button"
                  aria-label="Close quick word input"
                  onClick={() => setOpen(false)}
                  className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.05] text-[#CBD5E1] transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </>
  );
}
