import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Sparkles, Trash2 } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { SPRING_UI, TAP_SCALE } from '../../lib/motion';
import { sfx } from '../../lib/sfx';
import {
  getGeminiImageMode,
  hasGeminiKey,
  setGeminiImageMode,
  type GeminiImageMode,
} from '../../lib/gemini';
import { CyberButton } from '../../components/ui/CyberButton';

export interface TermDraftRow {
  key: string;
  term: string;
  definition: string;
  plainEnglish: string;
  synonyms: string;
  example: string;
  imageId?: string;
  aiGenerated?: boolean;
  showDetails?: boolean;
  enriching?: boolean;
}

let draftRowCounter = 0;

export function createEmptyDraftRow(): TermDraftRow {
  draftRowCounter += 1;
  return {
    key: `draft-row-${Date.now()}-${draftRowCounter}`,
    term: '',
    definition: '',
    plainEnglish: '',
    synonyms: '',
    example: '',
    imageId: undefined,
    aiGenerated: false,
    showDetails: false,
    enriching: false,
  };
}

export function createEmptyDraftRows(count: number): TermDraftRow[] {
  return Array.from({ length: Math.max(1, count) }, () => createEmptyDraftRow());
}

interface QuizletCardEditorProps {
  rows: TermDraftRow[];
  onChangeRows: React.Dispatch<React.SetStateAction<TermDraftRow[]>>;
  includeImages: boolean;
  onChangeIncludeImages: (val: boolean) => void;
  onEnrichRow: (rowKey: string) => Promise<void>;
  busy: boolean;
  idPrefix: 'add-term' | 'create-set';
}

const ROW_INPUT_CLASS =
  'min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-base text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] sm:text-sm';

export function QuizletCardEditor({
  rows,
  onChangeRows,
  includeImages,
  onChangeIncludeImages,
  onEnrichRow,
  busy,
  idPrefix,
}: QuizletCardEditorProps) {
  const prefersReduced = useReducedMotion() ?? false;
  const termInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const [imageMode, setImageMode] = useState<GeminiImageMode>(() => getGeminiImageMode());
  const keyReady = hasGeminiKey();

  const toggleImageMode = () => {
    const next: GeminiImageMode = imageMode === 'GEMINI' ? 'KEYLESS' : 'GEMINI';
    setGeminiImageMode(next);
    setImageMode(next);
    sfx.click();
  };

  const updateRow = (key: string, patch: Partial<TermDraftRow>) => {
    onChangeRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row))
    );
  };

  const appendRowsAndFocus = (count: number, focusNew = true) => {
    const newRows = createEmptyDraftRows(count);
    const firstKey = newRows[0]?.key;
    onChangeRows((prev) => [...prev, ...newRows]);
    sfx.click();
    if (focusNew && firstKey) {
      requestAnimationFrame(() => {
        termInputRefs.current.get(firstKey)?.focus();
      });
    }
  };

  const removeRow = (key: string) => {
    if (rows.length <= 1 || busy) return;
    sfx.click();
    onChangeRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));
  };

  const filledRows = rows.filter((r) => r.term.trim().length > 0);
  const autoEnrichCount = filledRows.filter((r) => !r.definition.trim()).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-bold tracking-wider text-[#00F0FF]">
          TERM CARDS ({filledRows.length} READY
          {autoEnrichCount > 0 ? ` • ${autoEnrichCount} WORD-ONLY AUTO-ENRICH` : ''})
        </span>
        <span className="font-mono text-[10px] text-[#CBD5E1]/80">
          TIP: PRESS TAB AT LAST DEFINITION TO ADD NEXT CARD
        </span>
      </div>

      <div className="space-y-2.5">
        {rows.map((row, idx) => {
          const isLastRow = idx === rows.length - 1;
          const termInputId =
            idPrefix === 'add-term' && idx === 0
              ? 'add-term-word'
              : `${idPrefix}-word-${idx}`;
          const defInputId =
            idPrefix === 'add-term' && idx === 0
              ? 'add-term-definition'
              : `${idPrefix}-def-${idx}`;
          const plainInputId =
            idPrefix === 'add-term' && idx === 0
              ? 'add-term-plain-english'
              : `${idPrefix}-plain-${idx}`;
          const synInputId =
            idPrefix === 'add-term' && idx === 0
              ? 'add-term-synonyms'
              : `${idPrefix}-syn-${idx}`;
          const exInputId =
            idPrefix === 'add-term' && idx === 0
              ? 'add-term-example'
              : `${idPrefix}-ex-${idx}`;

          return (
            <div
              key={row.key}
              data-quizlet-card-row={idx}
              className="spatial-subcard space-y-2.5 rounded-xl p-3 sm:p-3.5"
            >
              {/* Row Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                <span className="inline-flex h-6 min-w-[28px] items-center justify-center rounded-md border border-[#00F0FF]/40 bg-[#00F0FF]/12 px-2 font-mono text-[11px] font-bold tabular-nums text-[#00F0FF]">
                  {String(idx + 1).padStart(2, '0')}
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  <CyberButton
                    type="button"
                    size="sm"
                    variant="cyan"
                    disabled={!row.term.trim() || busy || Boolean(row.enriching)}
                    onClick={() => void onEnrichRow(row.key)}
                    className="min-h-[44px]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {row.enriching ? 'ENRICHING...' : 'AUTO-ENRICH'}
                  </CyberButton>

                  <motion.button
                    type="button"
                    aria-expanded={Boolean(row.showDetails)}
                    onClick={() => {
                      sfx.click();
                      updateRow(row.key, { showDetails: !row.showDetails });
                    }}
                    whileTap={prefersReduced ? undefined : TAP_SCALE}
                    transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                    className="touch-manipulation inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-xl border border-white/15 bg-white/[0.06] px-2.5 font-mono text-[11px] font-bold text-[#CBD5E1] transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                  >
                    {row.showDetails ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" /> LESS
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" /> DETAILS
                      </>
                    )}
                  </motion.button>

                  <motion.button
                    type="button"
                    aria-label={`Remove card ${idx + 1}`}
                    disabled={rows.length <= 1 || busy}
                    onClick={() => removeRow(row.key)}
                    whileTap={rows.length <= 1 || busy || prefersReduced ? undefined : TAP_SCALE}
                    transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                    className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-[#CBD5E1] transition-colors hover:border-[#FF003C]/50 hover:text-[#FF6B8B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </motion.button>
                </div>
              </div>

              {/* Quizlet 2-Column Term & Definition Inputs */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={termInputId}
                    className="mb-1 block font-mono text-[10px] font-semibold tracking-wider text-[#CBD5E1]"
                  >
                    TERM (WORD / PHRASE)
                  </label>
                  <input
                    ref={(el) => {
                      if (el) termInputRefs.current.set(row.key, el);
                      else termInputRefs.current.delete(row.key);
                    }}
                    id={termInputId}
                    value={row.term}
                    disabled={busy}
                    onChange={(e) =>
                      updateRow(row.key, {
                        term: e.target.value,
                        imageId: undefined,
                      })
                    }
                    placeholder={idx === 0 ? 'e.g. ephemeral' : 'Enter word or leave blank...'}
                    className={ROW_INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor={defInputId}
                    className="mb-1 block font-mono text-[10px] font-semibold tracking-wider text-[#CBD5E1]"
                  >
                    DEFINITION (OPTIONAL — AUTO-ENRICH)
                  </label>
                  <input
                    id={defInputId}
                    value={row.definition}
                    disabled={busy}
                    onChange={(e) => updateRow(row.key, { definition: e.target.value })}
                    onKeyDown={(e) => {
                      if (
                        isLastRow &&
                        !busy &&
                        e.key === 'Tab' &&
                        !e.shiftKey &&
                        !e.altKey &&
                        !e.ctrlKey &&
                        !e.metaKey &&
                        row.term.trim().length > 0 &&
                        !row.showDetails
                      ) {
                        e.preventDefault();
                        appendRowsAndFocus(1, true);
                      }
                    }}
                    placeholder="Leave blank to auto-fill Vietnamese & English"
                    className={ROW_INPUT_CLASS}
                  />
                </div>
              </div>

              {/* Optional Details (Plain English, Synonyms, Example) */}
              {row.showDetails && (
                <div className="grid grid-cols-1 gap-2.5 border-t border-white/10 pt-2.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={plainInputId}
                      className="mb-1 block font-mono text-[10px] text-[#CBD5E1]"
                    >
                      PLAIN ENGLISH (OPTIONAL)
                    </label>
                    <input
                      id={plainInputId}
                      value={row.plainEnglish}
                      disabled={busy}
                      onChange={(e) => updateRow(row.key, { plainEnglish: e.target.value })}
                      placeholder="Simple everyday explanation..."
                      className={ROW_INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={synInputId}
                      className="mb-1 block font-mono text-[10px] text-[#CBD5E1]"
                    >
                      SYNONYMS (OPTIONAL)
                    </label>
                    <input
                      id={synInputId}
                      value={row.synonyms}
                      disabled={busy}
                      onChange={(e) => updateRow(row.key, { synonyms: e.target.value })}
                      placeholder="e.g. brief, short-lived, temporary"
                      className={ROW_INPUT_CLASS}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label
                      htmlFor={exInputId}
                      className="mb-1 block font-mono text-[10px] text-[#CBD5E1]"
                    >
                      EXAMPLE SENTENCE OR $LATEX$ FORMULA (OPTIONAL)
                    </label>
                    <input
                      id={exInputId}
                      value={row.example}
                      disabled={busy}
                      onChange={(e) => updateRow(row.key, { example: e.target.value })}
                      placeholder="Optional usage sentence or $x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$"
                      className={ROW_INPUT_CLASS}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add Card Controls + Illustration Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <CyberButton
            type="button"
            variant="cyan"
            size="sm"
            disabled={busy}
            onClick={() => appendRowsAndFocus(1, true)}
            className="min-h-[44px]"
          >
            <Plus className="h-4 w-4" /> + ADD CARD
          </CyberButton>
          <CyberButton
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => appendRowsAndFocus(5, true)}
            className="min-h-[44px]"
          >
            <Plus className="h-4 w-4" /> + ADD 5 CARDS
          </CyberButton>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 font-mono text-xs text-[#CBD5E1]">
            <input
              type="checkbox"
              checked={includeImages}
              disabled={busy}
              onChange={(e) => onChangeIncludeImages(e.target.checked)}
              className="h-4 w-4 rounded border-white/25 bg-[#05060C] text-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
            />
            <span>Generate illustrations</span>
          </label>
          {includeImages && (
            <button
              type="button"
              data-testid={`${idPrefix}-image-mode-pill`}
              disabled={busy}
              onClick={toggleImageMode}
              title={
                imageMode === 'GEMINI'
                  ? 'Click to switch illustration engine back to Keyless (Free)'
                  : 'Click to generate bespoke illustrations with your Gemini API key'
              }
              className={`touch-manipulation inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] disabled:opacity-50 ${
                imageMode === 'GEMINI'
                  ? 'border-[#FCEE09]/60 bg-[#FCEE09]/14 text-[#FCEE09] hover:border-[#FCEE09]'
                  : 'border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:border-[#00F0FF]'
              }`}
            >
              {imageMode === 'GEMINI'
                ? keyReady
                  ? 'GEMINI AI (API KEY)'
                  : 'GEMINI AI (NEEDS KEY)'
                : 'KEYLESS (FREE)'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
