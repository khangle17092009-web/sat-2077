import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  Brain,
  CheckCircle2,
  ClipboardCheck,
  Grid2x2,
  Keyboard,
  Layers,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  Trophy,
} from 'lucide-react';
import { useApp } from '../../store/AppContext';
import type { MemoryShard, ShardTier, SrsRating } from '../../types/sat';
import { isShardDue, previewNextIntervalLabel } from '../../lib/srs';
import { sfx } from '../../lib/sfx';
import { SPRING_GENTLE, SPRING_UI, TAP_SCALE } from '../../lib/motion';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { CyberButton } from '../../components/ui/CyberButton';
import { BillboardHeader } from '../../components/ui/BillboardHeader';
import { MathText } from '../../components/ui/MathText';
import { ShardImage } from './ShardImage';
import { LearnMode } from './activeRecall/LearnMode';
import { MatchMode } from './activeRecall/MatchMode';
import { WriteMode } from './activeRecall/WriteMode';
import { TestMode } from './activeRecall/TestMode';
import {
  formatMatchMs,
  KATEX_SAFE_WRAPPER,
  prioritizeShards,
  type DeckFilterTier,
  type DeckScope,
  type RecallModeId,
  type SessionSizeOption,
} from './activeRecall/recallUtils';

const DECKS: {
  id: DeckFilterTier;
  title: string;
  subtitle: string;
  accent: 'cyan' | 'yellow' | 'crimson' | 'green' | 'magenta';
}[] = [
  {
    id: 'ALL',
    title: 'ALL SHARDS // FULL MATRIX',
    subtitle: 'Combined SAT Vocab, KaTeX Formulas & Custom',
    accent: 'magenta',
  },
  {
    id: 'FOUNDATION',
    title: 'TIER 01 // FOUNDATION',
    subtitle: '1300 SAT Vocab • Words 001–403',
    accent: 'cyan',
  },
  {
    id: 'INTERMEDIATE',
    title: 'TIER 02 // INTERMEDIATE',
    subtitle: '1300 SAT Vocab • Words 404–917',
    accent: 'yellow',
  },
  {
    id: 'ADVANCED',
    title: 'TIER 03 // ADVANCED',
    subtitle: '1300 SAT Vocab • Words 918–1300',
    accent: 'crimson',
  },
  {
    id: 'MATH_FORMULA',
    title: 'MATH FORMULAS // KaTeX',
    subtitle: 'Core Digital SAT Equations & Rules',
    accent: 'green',
  },
  {
    id: 'CUSTOM',
    title: 'CUSTOM SHARDS',
    subtitle: 'User-Created, AI-Generated & Imported Cards',
    accent: 'cyan',
  },
];

const STUDY_MODES: {
  id: RecallModeId;
  label: string;
  shortLabel: string;
  icon: typeof Sparkles;
}[] = [
  { id: 'FLASHCARDS', label: 'Flashcards', shortLabel: 'SM-2 Flip', icon: Sparkles },
  { id: 'LEARN', label: 'Learn', shortLabel: 'Learn', icon: Brain },
  { id: 'MATCH', label: 'Match', shortLabel: 'Match', icon: Grid2x2 },
  { id: 'WRITE', label: 'Write', shortLabel: 'Write', icon: Keyboard },
  { id: 'TEST', label: 'Test', shortLabel: 'Test', icon: ClipboardCheck },
];

const SESSION_SIZES: { id: SessionSizeOption; label: string }[] = [
  { id: '10', label: '10' },
  { id: '20', label: '20' },
  { id: 'DUE_FIRST', label: 'Due First' },
];

const INPUT_CLASS =
  'min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-base text-[#F8FAFC] placeholder-[#CBD5E1]/55 focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] sm:text-sm';

const SELECT_CLASS =
  'min-h-[44px] rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 font-mono text-xs text-[#F8FAFC] focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]';

export function MemoryShards() {
  const { shards, state, reviewShard, importShards, deleteCustomShard, routePulse } = useApp();
  const prefersReduced = useReducedMotion() ?? false;

  const [inArena, setInArena] = useState(false);
  const initialPulseRef = useState(() => routePulse)[0];

  useEffect(() => {
    if (routePulse !== initialPulseRef) {
      setInArena(false);
      setFlipped(false);
    }
  }, [routePulse, initialPulseRef]);
  const [activeMode, setActiveMode] = useState<RecallModeId>('FLASHCARDS');
  const [selectedTier, setSelectedTier] = useState<DeckFilterTier>('FOUNDATION');
  const [deckScope, setDeckScope] = useState<DeckScope>('ALL');
  const [sessionSize, setSessionSize] = useState<SessionSizeOption>('10');

  const [flipped, setFlipped] = useState(false);
  const [browseTier, setBrowseTier] = useState<'ALL' | ShardTier>('FOUNDATION');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

  // Add custom shard state
  const [showAdd, setShowAdd] = useState(false);
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [newExample, setNewExample] = useState('');
  const [newSynonyms, setNewSynonyms] = useState('');

  const tierShards = useMemo(() => {
    if (selectedTier === 'ALL') return shards;
    return shards.filter((s) => s.tier === selectedTier);
  }, [shards, selectedTier]);

  const scopedPool = useMemo(() => {
    const now = Date.now();
    if (deckScope === 'DUE') {
      return tierShards.filter((s) => isShardDue(state.srsMap[s.id], now));
    }
    return tierShards;
  }, [tierShards, deckScope, state.srsMap]);

  const flashcardQueue = useMemo(() => {
    if (!inArena || activeMode !== 'FLASHCARDS') return [];
    if (deckScope === 'DUE') return scopedPool;
    return prioritizeShards(tierShards, state.srsMap);
  }, [inArena, activeMode, deckScope, scopedPool, tierShards, state.srsMap]);

  const currentCard = flashcardQueue[0];

  const handleFlip = () => {
    sfx.flip();
    setFlipped((f) => !f);
  };

  const handleRate = (rating: SrsRating) => {
    if (!currentCard) return;
    reviewShard(currentCard.id, rating);
    setFlipped(false);
  };

  // Keyboard shortcuts during SM-2 Flashcard review ONLY: Space = Flip, 1-4 = Rate
  useEffect(() => {
    if (!inArena || activeMode !== 'FLASHCARDS' || !currentCard) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handleFlip();
      } else if (flipped) {
        if (e.key === '1') handleRate('AGAIN');
        if (e.key === '2') handleRate('HARD');
        if (e.key === '3') handleRate('GOOD');
        if (e.key === '4') handleRate('EASY');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inArena, activeMode, flipped, currentCard?.id]);

  // Paginated Lexicon Explorer
  const filteredLexicon = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shards.filter((s) => {
      if (browseTier !== 'ALL' && s.tier !== browseTier) return false;
      if (!q) return true;
      return (
        s.front.toLowerCase().includes(q) ||
        s.backMeaning.toLowerCase().includes(q) ||
        (s.synonyms ?? '').toLowerCase().includes(q) ||
        (s.sourceContext ?? '').toLowerCase().includes(q)
      );
    });
  }, [shards, browseTier, search]);

  const pageSize = 30;
  const totalPages = Math.max(1, Math.ceil(filteredLexicon.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const visibleLexicon = filteredLexicon.slice(
    safePage * pageSize,
    safePage * pageSize + pageSize
  );

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFront.trim() || !newBack.trim()) return;
    const item: MemoryShard = {
      id: `custom-shard-${Date.now()}`,
      tier: 'CUSTOM',
      front: newFront.trim(),
      backMeaning: newBack.trim(),
      example: newExample.trim() || undefined,
      synonyms: newSynonyms.trim() || undefined,
    };
    importShards([item]);
    setNewFront('');
    setNewBack('');
    setNewExample('');
    setNewSynonyms('');
    setShowAdd(false);
  };

  const launchMode = (tier: DeckFilterTier, mode: RecallModeId) => {
    sfx.click();
    setSelectedTier(tier);
    setActiveMode(mode);
    setFlipped(false);
    setInArena(true);
  };

  const openCustomCreatorFromArena = () => {
    setInArena(false);
    setShowAdd(true);
  };

  // Telemetry values
  const recallStats = state.profile.recallStats;
  const totalSessions = recallStats?.totalSessions ?? 0;
  const totalAnswered = recallStats?.totalQuestionsAnswered ?? 0;
  const totalCorrect = recallStats?.totalCorrect ?? 0;
  const recallAccuracy =
    totalAnswered > 0 ? `${Math.round((totalCorrect / totalAnswered) * 100)}%` : '--';
  const bestMatchEntries = Object.entries(recallStats?.bestMatchMsByTier ?? {});
  const fastestOverallMs =
    bestMatchEntries.length > 0
      ? Math.min(...bestMatchEntries.map(([, ms]) => ms))
      : null;

  const tierCounts = useMemo(() => {
    const counts: Record<DeckFilterTier, number> = {
      ALL: shards.length,
      FOUNDATION: 0,
      INTERMEDIATE: 0,
      ADVANCED: 0,
      MATH_FORMULA: 0,
      CUSTOM: 0,
    };
    for (const s of shards) {
      counts[s.tier] = (counts[s.tier] ?? 0) + 1;
    }
    return counts;
  }, [shards]);

  if (inArena) {
    const currentSrs = currentCard ? state.srsMap[currentCard.id] : undefined;

    return (
      <div className="space-y-5">
        {/* Unified Study Arena Header & Mode Switcher */}
        <CyberPanel
          accent="cyan"
          title="NEURAL RECALL ARENA"
          subtitle={`Active Deck: ${selectedTier} • ${scopedPool.length} shard${scopedPool.length === 1 ? '' : 's'} in scope`}
          rightSlot={
            <CyberButton
              size="sm"
              variant="ghost"
              className="min-h-[44px]"
              onClick={() => {
                setInArena(false);
                setFlipped(false);
              }}
            >
              <ArrowLeft className="h-4 w-4" /> DECKS
            </CyberButton>
          }
        >
          <div className="space-y-3 p-4">
            {/* Mode Switcher Tabs */}
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              {STUDY_MODES.map((m) => {
                const Icon = m.icon;
                const active = activeMode === m.id;
                return (
                  <motion.button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      sfx.click();
                      setActiveMode(m.id);
                      setFlipped(false);
                    }}
                    whileTap={prefersReduced ? undefined : TAP_SCALE}
                    transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                    className={`relative touch-manipulation flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl px-3.5 py-2 font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                      active
                        ? 'text-[#00F0FF]'
                        : 'spatial-subcard text-[#CBD5E1] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId={prefersReduced ? undefined : 'shards-arena-mode-pill'}
                        transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-xl border border-[#00F0FF]/65 bg-[#00F0FF]/15 shadow-[0_0_14px_rgba(0,240,255,0.16)]"
                      />
                    )}
                    <Icon className="relative z-10 h-4 w-4 shrink-0" />
                    <span className="relative z-10">{m.label}</span>
                  </motion.button>
                );
              })}
            </div>

            {/* Deck / Scope / Session Size Controls */}
            <div className="flex flex-wrap items-center gap-2.5 border-t border-white/10 pt-3">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="arena-deck-select"
                  className="font-mono text-[11px] text-[#CBD5E1]"
                >
                  DECK:
                </label>
                <select
                  id="arena-deck-select"
                  aria-label="Study deck"
                  value={selectedTier}
                  onChange={(e) => {
                    setSelectedTier(e.target.value as DeckFilterTier);
                    setFlipped(false);
                  }}
                  className={SELECT_CLASS}
                >
                  {DECKS.map((d) => (
                    <option key={d.id} value={d.id} className="bg-[#0A0C16] text-[#F8FAFC]">
                      {d.id} ({tierCounts[d.id]})
                    </option>
                  ))}
                </select>
              </div>

              {/* Scope Toggle: ALL vs DUE */}
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-[#CBD5E1]">SCOPE:</span>
                {(['ALL', 'DUE'] as const).map((sc) => {
                  const active = deckScope === sc;
                  return (
                    <motion.button
                      key={sc}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        sfx.click();
                        setDeckScope(sc);
                        setFlipped(false);
                      }}
                      whileTap={prefersReduced ? undefined : TAP_SCALE}
                      transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                      className={`touch-manipulation min-h-[44px] cursor-pointer rounded-xl px-3 font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                        active
                          ? 'border border-[#FCEE09]/65 bg-[#FCEE09]/15 text-[#FCEE09]'
                          : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      {sc === 'ALL' ? 'ALL' : 'DUE ONLY'}
                    </motion.button>
                  );
                })}
              </div>

              {/* Session Size */}
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-[#CBD5E1]">SIZE:</span>
                {SESSION_SIZES.map((sz) => {
                  const active = sessionSize === sz.id;
                  return (
                    <motion.button
                      key={sz.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        sfx.click();
                        setSessionSize(sz.id);
                      }}
                      whileTap={prefersReduced ? undefined : TAP_SCALE}
                      transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                      className={`touch-manipulation min-h-[44px] cursor-pointer rounded-xl px-3 font-mono text-xs font-bold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                        active
                          ? 'border border-[#00FF9F]/60 bg-[#00FF9F]/15 text-[#00FF9F]'
                          : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      {sz.label}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </div>
        </CyberPanel>

        {/* Active Mode Content */}
        <AnimatePresence mode="wait">
          {activeMode === 'FLASHCARDS' && (
            <motion.div
              key="mode-flashcards"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
              className="mx-auto max-w-3xl space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div className="font-mono text-xs text-[#00F0FF]">
                  // SM-2 NEURAL MEMORY ARENA
                </div>
                <div className="font-mono text-xs tabular-nums text-[#CBD5E1]">
                  {selectedTier} DECK ({flashcardQueue.length}{' '}
                  {deckScope === 'DUE' ? 'DUE' : 'QUEUED'})
                </div>
              </div>

              {!currentCard ? (
                <CyberPanel accent="green">
                  <div className="space-y-3 p-8 text-center">
                    <CheckCircle2 className="mx-auto h-10 w-10 text-[#00FF9F]" />
                    <h2 className="hud-display text-xl font-bold text-[#00FF9F]">
                      {selectedTier === 'CUSTOM' && tierShards.length === 0
                        ? 'NO CUSTOM SHARDS YET'
                        : 'DECK SYNCHRONIZED'}
                    </h2>
                    <p className="text-sm text-[#CBD5E1]">
                      {selectedTier === 'CUSTOM' && tierShards.length === 0
                        ? 'Add custom vocabulary or KaTeX shards to begin reviewing.'
                        : `No memory shards due right now in ${selectedTier}.`}
                    </p>
                    <div className="flex flex-wrap justify-center gap-3 pt-2">
                      {selectedTier === 'CUSTOM' && tierShards.length === 0 && (
                        <CyberButton
                          variant="primary"
                          className="min-h-[44px]"
                          onClick={openCustomCreatorFromArena}
                        >
                          <Plus className="h-4 w-4" /> CREATE CUSTOM SHARD
                        </CyberButton>
                      )}
                      {deckScope === 'DUE' && tierShards.length > 0 && (
                        <CyberButton
                          variant="primary"
                          className="min-h-[44px]"
                          onClick={() => setDeckScope('ALL')}
                        >
                          <Sparkles className="h-4 w-4" /> STUDY ALL ({tierShards.length})
                        </CyberButton>
                      )}
                      <CyberButton
                        variant="ghost"
                        className="min-h-[44px]"
                        onClick={() => setInArena(false)}
                      >
                        RETURN TO DECKS
                      </CyberButton>
                    </div>
                  </div>
                </CyberPanel>
              ) : (
                <div className="space-y-4">
                  <motion.button
                    type="button"
                    onClick={handleFlip}
                    aria-live="polite"
                    whileTap={prefersReduced ? undefined : TAP_SCALE}
                    transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                    className="spatial-glass touch-manipulation relative flex min-h-[290px] w-full cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border-[#00F0FF]/40 p-5 text-left shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] sm:p-6"
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 right-4 left-4 h-px bg-gradient-to-r from-transparent via-[#00F0FF]/55 to-transparent"
                    />

                    <div className="flex w-full items-center justify-between gap-2 font-mono text-[11px] text-[#00F0FF]">
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums">
                          {currentCard.tier} {currentCard.index ? `#${currentCard.index}` : ''}
                        </span>
                        {currentCard.aiGenerated && (
                          <span className="inline-flex items-center gap-1 rounded border border-[#FF2A85]/45 bg-[#FF2A85]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#FF5FA3]">
                            <Sparkles className="h-2.5 w-2.5" /> AI
                          </span>
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                        <RotateCw className="h-3.5 w-3.5" />
                        {flipped ? 'BACK (CLICK / SPACE)' : 'FRONT (CLICK / SPACE TO FLIP)'}
                      </span>
                    </div>

                    {!flipped ? (
                      <div className="my-auto w-full min-w-0 py-8 text-center">
                        <div className="hud-display break-words text-3xl font-extrabold text-[#FCEE09] sm:text-4xl">
                          {currentCard.front}
                        </div>
                        <p className="mt-3 font-mono text-xs text-[#CBD5E1]">
                          Recall definition, usage, or formula before flipping
                        </p>
                        {currentCard.sourceContext && currentCard.sourceContext.trim().length > 0 && (
                          <p className="mx-auto mt-3 line-clamp-2 max-w-lg rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs italic text-[#CBD5E1]/90">
                            &ldquo;{currentCard.sourceContext}&rdquo;
                          </p>
                        )}
                      </div>
                    ) : (
                      <motion.div
                        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
                        className="my-auto w-full min-w-0 py-4"
                      >
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                          <div className="min-w-0 flex-1 space-y-3.5">
                            <div>
                              <div className="font-mono text-[10px] uppercase text-[#00F0FF]">
                                TARGET
                              </div>
                              <div className="hud-display break-words text-xl font-bold text-[#FCEE09]">
                                {currentCard.front}
                              </div>
                            </div>

                            <div>
                              <div className="font-mono text-[10px] uppercase text-[#00FF9F]">
                                MEANING / CONCEPT
                              </div>
                              <div className="mt-0.5 text-base font-semibold text-white">
                                {currentCard.backMeaning}
                              </div>
                            </div>

                            {currentCard.example && (
                              <div
                                className={`spatial-subcard rounded-xl border-l-2 border-l-[#00F0FF] px-3.5 py-2.5 text-sm text-[#F8FAFC] ${KATEX_SAFE_WRAPPER}`}
                              >
                                <MathText text={currentCard.example} />
                              </div>
                            )}

                            {currentCard.sourceContext && currentCard.sourceContext.trim().length > 0 && (
                              <div className="spatial-subcard rounded-xl border-l-2 border-l-[#FF2A85] px-3.5 py-2 text-xs text-[#CBD5E1]">
                                <span className="mb-0.5 block font-mono text-[10px] uppercase text-[#FF5FA3]">
                                  STUDY CONTEXT
                                </span>
                                <span className="italic">&ldquo;{currentCard.sourceContext}&rdquo;</span>
                              </div>
                            )}

                            {currentCard.synonyms && currentCard.synonyms.trim().length > 0 && (
                              <div className="font-mono text-xs text-[#CBD5E1]">
                                <span className="text-[#FCEE09]">SYNONYMS / NOTE: </span>
                                {currentCard.synonyms}
                              </div>
                            )}
                          </div>

                          {(currentCard.imageId || currentCard.imageUrl) && (
                            <ShardImage
                              imageId={currentCard.imageId}
                              imageUrl={currentCard.imageUrl}
                              alt={currentCard.front}
                              variant="card"
                            />
                          )}
                        </div>
                      </motion.div>
                    )}

                    <div className="font-mono text-xs tabular-nums text-[#CBD5E1]">
                      REPS: {currentSrs?.repetitions ?? 0} • EASE:{' '}
                      {currentSrs?.easeFactor?.toFixed(2) ?? '2.50'}
                    </div>
                  </motion.button>

                  {/* 4 SM-2 Rating Buttons */}
                  {flipped ? (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {(
                        [
                          { r: 'AGAIN', label: '1: AGAIN', variant: 'crimson' },
                          { r: 'HARD', label: '2: HARD', variant: 'ghost' },
                          { r: 'GOOD', label: '3: GOOD', variant: 'cyan' },
                          { r: 'EASY', label: '4: EASY', variant: 'green' },
                        ] as const
                      ).map((btn) => (
                        <CyberButton
                          key={btn.r}
                          variant={btn.variant}
                          className="min-h-[48px] flex-col py-2.5"
                          onClick={() => handleRate(btn.r)}
                        >
                          <span>{btn.label}</span>
                          <span className="font-mono text-[10px] tabular-nums opacity-85">
                            {previewNextIntervalLabel(currentSrs, btn.r)}
                          </span>
                        </CyberButton>
                      ))}
                    </div>
                  ) : (
                    <CyberButton
                      variant="primary"
                      className="min-h-[48px] w-full"
                      onClick={handleFlip}
                    >
                      REVEAL MEMORY SHARD (SPACE)
                    </CyberButton>
                  )}
                </div>
              )}
            </motion.div>
          )}

          {activeMode === 'LEARN' && (
            <motion.div
              key="mode-learn"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
            >
              <LearnMode
                tier={selectedTier}
                scope={deckScope}
                sessionSize={sessionSize}
                pool={scopedPool}
                tierShards={tierShards}
                allShards={shards}
                onExit={() => setInArena(false)}
                onSwitchScopeAll={() => setDeckScope('ALL')}
                onOpenCreateCustom={openCustomCreatorFromArena}
                onSwitchTier={(t) => setSelectedTier(t)}
              />
            </motion.div>
          )}

          {activeMode === 'MATCH' && (
            <motion.div
              key="mode-match"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
            >
              <MatchMode
                tier={selectedTier}
                scope={deckScope}
                sessionSize={sessionSize}
                pool={scopedPool}
                tierShards={tierShards}
                allShards={shards}
                onExit={() => setInArena(false)}
                onSwitchScopeAll={() => setDeckScope('ALL')}
                onOpenCreateCustom={openCustomCreatorFromArena}
                onSwitchTier={(t) => setSelectedTier(t)}
              />
            </motion.div>
          )}

          {activeMode === 'WRITE' && (
            <motion.div
              key="mode-write"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
            >
              <WriteMode
                tier={selectedTier}
                scope={deckScope}
                sessionSize={sessionSize}
                pool={scopedPool}
                tierShards={tierShards}
                allShards={shards}
                onExit={() => setInArena(false)}
                onSwitchScopeAll={() => setDeckScope('ALL')}
                onOpenCreateCustom={openCustomCreatorFromArena}
                onSwitchTier={(t) => setSelectedTier(t)}
              />
            </motion.div>
          )}

          {activeMode === 'TEST' && (
            <motion.div
              key="mode-test"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
            >
              <TestMode
                tier={selectedTier}
                scope={deckScope}
                sessionSize={sessionSize}
                pool={scopedPool}
                tierShards={tierShards}
                allShards={shards}
                onExit={() => setInArena(false)}
                onSwitchScopeAll={() => setDeckScope('ALL')}
                onOpenCreateCustom={openCustomCreatorFromArena}
                onSwitchTier={(t) => setSelectedTier(t)}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <BillboardHeader
        kicker="// SPACED REPETITION (SM-2) & ACTIVE RECALL SUITE"
        title={`MEMORY SHARDS (${shards.length.toLocaleString('en-US')})`}
        subtitle="1,300 SAT Vocab + 24 KaTeX Formulas • SM-2 Flip, Learn, Match, Write & Test."
        sticker="SRS"
        rightSlot={
          <CyberButton
            variant="primary"
            className="min-h-[44px]"
            onClick={() => setShowAdd((s) => !s)}
          >
            <Plus className="h-4 w-4" /> ADD CUSTOM SHARD
          </CyberButton>
        }
      />

      {/* Create Custom Shard Form */}
      <AnimatePresence>
        {showAdd && (
          <motion.div
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={prefersReduced ? { duration: 0.1 } : SPRING_GENTLE}
          >
            <CyberPanel accent="yellow" label="CREATE NEW MEMORY SHARD">
              <form onSubmit={handleCreateCustom} className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="custom-shard-front" className="mb-1 block font-mono text-[11px] text-[#CBD5E1]">
                    FRONT (WORD OR FORMULA NAME)*
                  </label>
                  <input
                    id="custom-shard-front"
                    required
                    value={newFront}
                    onChange={(e) => setNewFront(e.target.value)}
                    placeholder="e.g. Ephemeral"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="custom-shard-back" className="mb-1 block font-mono text-[11px] text-[#CBD5E1]">
                    BACK (MEANING / DEFINITION)*
                  </label>
                  <input
                    id="custom-shard-back"
                    required
                    value={newBack}
                    onChange={(e) => setNewBack(e.target.value)}
                    placeholder="e.g. Lasting for a very short time"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="custom-shard-example" className="mb-1 block font-mono text-[11px] text-[#CBD5E1]">
                    EXAMPLE SENTENCE OR $LATEX$ FORMULA
                  </label>
                  <input
                    id="custom-shard-example"
                    value={newExample}
                    onChange={(e) => setNewExample(e.target.value)}
                    placeholder="Optional usage sentence or $$...$$"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="custom-shard-synonyms" className="mb-1 block font-mono text-[11px] text-[#CBD5E1]">
                    SYNONYMS / NOTES (OPTIONAL)
                  </label>
                  <input
                    id="custom-shard-synonyms"
                    value={newSynonyms}
                    onChange={(e) => setNewSynonyms(e.target.value)}
                    placeholder="e.g. transient, fleeting"
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="flex flex-wrap gap-2.5 pt-1 sm:col-span-2">
                  <CyberButton type="submit" variant="primary" className="min-h-[44px]">
                    SAVE SHARD
                  </CyberButton>
                  <CyberButton
                    type="button"
                    variant="ghost"
                    className="min-h-[44px]"
                    onClick={() => setShowAdd(false)}
                  >
                    CANCEL
                  </CyberButton>
                </div>
              </form>
            </CyberPanel>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active Recall Suite Launcher + Telemetry Strip */}
      <CyberPanel
        accent="magenta"
        title="ACTIVE RECALL SUITE // QUICK LAUNCH & TELEMETRY"
        rightSlot={
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 tabular-nums text-[#CBD5E1]">
              SESSIONS: <strong className="text-white">{totalSessions}</strong>
            </span>
            <span className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 tabular-nums text-[#CBD5E1]">
              ACC: <strong className="text-[#00FF9F]">{recallAccuracy}</strong>
            </span>
            <span className="hidden rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 tabular-nums text-[#CBD5E1] sm:inline-flex sm:items-center sm:gap-1">
              <Trophy className="h-3.5 w-3.5 text-[#FCEE09]" />
              BEST MATCH:{' '}
              <strong className="text-[#FCEE09]">
                {fastestOverallMs !== null ? formatMatchMs(fastestOverallMs) : '--'}
              </strong>
            </span>
          </div>
        }
      >
        <div className="space-y-4 p-4">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            {STUDY_MODES.map((m) => {
              const Icon = m.icon;
              const active = activeMode === m.id;
              return (
                <motion.button
                  key={m.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    sfx.click();
                    setActiveMode(m.id);
                  }}
                  whileTap={prefersReduced ? undefined : TAP_SCALE}
                  transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                  className={`touch-manipulation flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl px-3.5 py-2 font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                    active
                      ? 'border border-[#00F0FF]/65 bg-[#00F0FF]/18 text-[#00F0FF]'
                      : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{m.label}</span>
                </motion.button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="suite-deck-select"
                  className="font-mono text-[11px] text-[#CBD5E1]"
                >
                  DECK:
                </label>
                <select
                  id="suite-deck-select"
                  aria-label="Select deck tier"
                  value={selectedTier}
                  onChange={(e) => setSelectedTier(e.target.value as DeckFilterTier)}
                  className={SELECT_CLASS}
                >
                  {DECKS.map((d) => (
                    <option key={d.id} value={d.id} className="bg-[#0A0C16] text-[#F8FAFC]">
                      {d.id} ({tierCounts[d.id]})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-[#CBD5E1]">SCOPE:</span>
                {(['ALL', 'DUE'] as const).map((sc) => {
                  const active = deckScope === sc;
                  return (
                    <motion.button
                      key={sc}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        sfx.click();
                        setDeckScope(sc);
                      }}
                      whileTap={prefersReduced ? undefined : TAP_SCALE}
                      transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                      className={`touch-manipulation min-h-[44px] cursor-pointer rounded-xl px-3 font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                        active
                          ? 'border border-[#FCEE09]/65 bg-[#FCEE09]/15 text-[#FCEE09]'
                          : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      {sc === 'ALL' ? 'ALL' : 'DUE'}
                    </motion.button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-[#CBD5E1]">SIZE:</span>
                {SESSION_SIZES.map((sz) => {
                  const active = sessionSize === sz.id;
                  return (
                    <motion.button
                      key={sz.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        sfx.click();
                        setSessionSize(sz.id);
                      }}
                      whileTap={prefersReduced ? undefined : TAP_SCALE}
                      transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                      className={`touch-manipulation min-h-[44px] cursor-pointer rounded-xl px-3 font-mono text-xs font-bold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                        active
                          ? 'border border-[#00FF9F]/60 bg-[#00FF9F]/15 text-[#00FF9F]'
                          : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      {sz.label}
                    </motion.button>
                  );
                })}
              </div>
            </div>

            <CyberButton
              variant="primary"
              className="min-h-[44px]"
              onClick={() => launchMode(selectedTier, activeMode)}
            >
              <Sparkles className="h-4 w-4" /> LAUNCH {activeMode}
            </CyberButton>
          </div>
        </div>
      </CyberPanel>

      {/* Deck Overview Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {DECKS.map((t) => {
          const tierCards =
            t.id === 'ALL' ? shards : shards.filter((s) => s.tier === t.id);
          const now = Date.now();
          const due = tierCards.filter((s) => isShardDue(state.srsMap[s.id], now)).length;
          const mastered = tierCards.filter(
            (s) => (state.srsMap[s.id]?.intervalDays ?? 0) >= 6
          ).length;
          const tierBestMs = recallStats?.bestMatchMsByTier?.[t.id];

          return (
            <CyberPanel
              key={t.id}
              accent={t.accent}
              label={t.title}
              rightSlot={
                tierBestMs !== undefined ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-[#FCEE09]/35 bg-[#FCEE09]/10 px-2 py-0.5 font-mono text-[10px] tabular-nums text-[#FCEE09]">
                    <Trophy className="h-3 w-3" /> {formatMatchMs(tierBestMs)}
                  </span>
                ) : undefined
              }
            >
              <div className="flex flex-1 flex-col justify-between gap-4 p-4">
                <div>
                  <p className="text-xs text-[#CBD5E1]">{t.subtitle}</p>
                  <div className="spatial-subcard mt-3 grid grid-cols-3 gap-2 rounded-xl px-3 py-2.5 font-mono text-xs">
                    <div>
                      <div className="text-[10px] text-[#CBD5E1]">TOTAL</div>
                      <div className="font-bold tabular-nums text-white">{tierCards.length}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#CBD5E1]">DUE</div>
                      <div className="font-bold tabular-nums text-[#FCEE09]">{due}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#CBD5E1]">MASTERED</div>
                      <div className="font-bold tabular-nums text-[#00FF9F]">{mastered}</div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <CyberButton
                    variant={due > 0 ? 'primary' : 'ghost'}
                    className="min-h-[44px] w-full"
                    disabled={tierCards.length === 0}
                    onClick={() => launchMode(t.id, 'FLASHCARDS')}
                  >
                    <Sparkles className="h-4 w-4" />
                    {due > 0 ? `SM-2 FLIP (${due} DUE)` : 'SM-2 FLIP (ALL CAUGHT UP)'}
                  </CyberButton>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(
                      [
                        { mode: 'LEARN', label: 'Learn', icon: Brain },
                        { mode: 'MATCH', label: 'Match', icon: Grid2x2 },
                        { mode: 'WRITE', label: 'Write', icon: Keyboard },
                        { mode: 'TEST', label: 'Test', icon: ClipboardCheck },
                      ] as const
                    ).map((action) => {
                      const ActionIcon = action.icon;
                      return (
                        <motion.button
                          key={action.mode}
                          type="button"
                          disabled={tierCards.length === 0}
                          aria-label={`${action.label} ${t.id}`}
                          onClick={() => launchMode(t.id, action.mode)}
                          whileTap={
                            tierCards.length === 0 || prefersReduced ? undefined : TAP_SCALE
                          }
                          transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                          className="spatial-subcard touch-manipulation flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 py-2 font-mono text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#00F0FF]/55 hover:bg-white/[0.09] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] disabled:pointer-events-none disabled:opacity-40"
                        >
                          <ActionIcon className="h-3.5 w-3.5 shrink-0 text-[#00F0FF]" />
                          <span>{action.label}</span>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </CyberPanel>
          );
        })}
      </div>

      {/* Fast Paginated Lexicon Explorer */}
      <CyberPanel
        accent="cyan"
        label={`LEXICON EXPLORER // ${filteredLexicon.length} SHARDS`}
      >
        <div className="space-y-4 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Browse tier"
              value={browseTier}
              onChange={(e) => {
                setBrowseTier(e.target.value as 'ALL' | ShardTier);
                setPage(0);
              }}
              className={SELECT_CLASS}
            >
              <option value="ALL" className="bg-[#0A0C16] text-[#F8FAFC]">
                ALL TIERS ({shards.length})
              </option>
              <option value="FOUNDATION" className="bg-[#0A0C16] text-[#F8FAFC]">
                FOUNDATION ({tierCounts.FOUNDATION})
              </option>
              <option value="INTERMEDIATE" className="bg-[#0A0C16] text-[#F8FAFC]">
                INTERMEDIATE ({tierCounts.INTERMEDIATE})
              </option>
              <option value="ADVANCED" className="bg-[#0A0C16] text-[#F8FAFC]">
                ADVANCED ({tierCounts.ADVANCED})
              </option>
              <option value="MATH_FORMULA" className="bg-[#0A0C16] text-[#F8FAFC]">
                MATH FORMULAS ({tierCounts.MATH_FORMULA})
              </option>
              <option value="CUSTOM" className="bg-[#0A0C16] text-[#F8FAFC]">
                CUSTOM ({tierCounts.CUSTOM})
              </option>
            </select>

            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#CBD5E1]" />
              <input
                type="search"
                aria-label="Search vocabulary or formulas"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                placeholder="Search word, Vietnamese meaning, or synonym..."
                className="min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] py-2 pr-3.5 pl-9 font-mono text-base text-[#F8FAFC] placeholder-[#CBD5E1]/55 focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] sm:text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {visibleLexicon.map((card) => (
              <div
                key={card.id}
                className="spatial-subcard min-w-0 overflow-hidden rounded-xl p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 break-words font-mono text-sm font-bold text-[#FCEE09]">
                    {card.index ? `${String(card.index).padStart(3, '0')}. ` : ''}
                    {card.front}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {card.aiGenerated && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#FF2A85]/45 bg-[#FF2A85]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FF5FA3]">
                        <Sparkles className="h-2.5 w-2.5" /> AI
                      </span>
                    )}
                    <span className="shrink-0 rounded-md border border-[#00F0FF]/35 bg-[#00F0FF]/10 px-2 py-0.5 font-mono text-[10px] text-[#00F0FF]">
                      {card.tier}
                    </span>
                    {card.tier === 'CUSTOM' && (
                      <button
                        type="button"
                        onClick={() => deleteCustomShard(card.id)}
                        aria-label={`Delete custom shard ${card.front}`}
                        title="Delete custom shard"
                        className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-[#FF003C]/35 bg-[#FF003C]/10 text-[#FF6B8B] transition-colors hover:border-[#FF003C]/70 hover:bg-[#FF003C]/20 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-1.5 flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-white">{card.backMeaning}</p>
                    {card.example && (
                      <div className={`mt-1.5 text-xs text-[#CBD5E1] ${KATEX_SAFE_WRAPPER}`}>
                        <MathText text={card.example} />
                      </div>
                    )}
                    {card.sourceContext && card.sourceContext.trim().length > 0 && (
                      <p className="mt-1.5 line-clamp-2 text-[11px] italic text-[#CBD5E1]/85">
                        Context: &ldquo;{card.sourceContext}&rdquo;
                      </p>
                    )}
                    {card.synonyms && card.synonyms.trim().length > 0 && (
                      <p className="mt-1 font-mono text-[11px] text-[#94A3B8]">
                        Syn: {card.synonyms}
                      </p>
                    )}
                  </div>
                  {(card.imageId || card.imageUrl) && (
                    <ShardImage
                      imageId={card.imageId}
                      imageUrl={card.imageUrl}
                      alt={card.front}
                      variant="thumb"
                    />
                  )}
                </div>
              </div>
            ))}
          </div>

          {visibleLexicon.length === 0 && (
            <div className="spatial-subcard rounded-xl p-6 text-center text-sm text-[#CBD5E1]">
              No memory shards match your current filter.
            </div>
          )}

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3 font-mono text-xs">
            <span className="tabular-nums text-[#CBD5E1]">
              <Layers className="mr-1.5 inline h-3.5 w-3.5 text-[#00F0FF]" />
              PAGE {safePage + 1} / {totalPages}
            </span>
            <div className="flex gap-2.5">
              <CyberButton
                size="sm"
                variant="ghost"
                className="min-h-[44px]"
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                PREV
              </CyberButton>
              <CyberButton
                size="sm"
                variant="cyan"
                className="min-h-[44px]"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              >
                NEXT
              </CyberButton>
            </div>
          </div>
        </div>
      </CyberPanel>
    </div>
  );
}
