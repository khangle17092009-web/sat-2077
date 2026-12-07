import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  CheckCircle2,
  Grid2x2,
  Keyboard,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  Timer,
  Trophy,
  Volume2,
} from 'lucide-react';
import { useApp } from '../../../store/AppContext';
import { sfx } from '../../../lib/sfx';
import { speakEnglishTerm } from '../../../lib/studySetUtils';
import { SPRING_BOUNCE, SPRING_UI, TAP_SCALE } from '../../../lib/motion';
import { CyberPanel } from '../../../components/ui/CyberPanel';
import { CyberButton } from '../../../components/ui/CyberButton';
import { MathText } from '../../../components/ui/MathText';
import type { StudyTerm } from '../../../types/sat';
import { ShardImage } from '../ShardImage';
import {
  buildMatchPairs,
  deduplicateRecallResults,
  formatMatchMs,
  getMatchRightText,
  getTermDefinitionText,
  KATEX_SAFE_WRAPPER,
  shuffleArray,
  type StudyModeCommonProps,
} from './recallUtils';

interface MatchTile {
  tileId: string;
  termId: string;
  side: 'LEFT' | 'RIGHT';
  text: string;
}

export function MatchMode({
  studySet,
  scope,
  pool,
  allSetTerms,
  onExit,
  onSwitchMode,
  onSwitchScopeAll,
  onOpenAddTerm,
  onToggleStar,
  onSpeakTerm,
}: StudyModeCommonProps) {
  const { state, recordRecallResult } = useApp();
  const prefersReduced = useReducedMotion() ?? false;

  const [pairTerms, setPairTerms] = useState<StudyTerm[]>([]);
  const [tiles, setTiles] = useState<MatchTile[]>([]);
  const [matchedIds, setMatchedIds] = useState<Set<string>>(() => new Set());
  const [mistakeIds, setMistakeIds] = useState<Set<string>>(() => new Set());
  const [mistakeCount, setMistakeCount] = useState(0);
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [mismatchPair, setMismatchPair] = useState<[string, string] | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [clearedMs, setClearedMs] = useState<number | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);
  const [xpEarned, setXpEarned] = useState(0);
  const [liveStatus, setLiveStatus] = useState('Select a term and its matching meaning or formula.');

  const startTimeRef = useRef<number>(0);
  const mismatchTimerRef = useRef<number | null>(null);
  const submittedRef = useRef(false);
  const srsSnapshotRef = useRef(state.srsMap);
  srsSnapshotRef.current = state.srsMap;
  const lastSeedMetaRef = useRef<{ key: string; len: number } | null>(null);

  const bestMatchMs = state.profile.recallStats?.bestMatchMsByTier?.[studySet.id];
  const bestMatchRef = useRef<number | undefined>(bestMatchMs);
  bestMatchRef.current = bestMatchMs;

  const speakTerm = useCallback(
    (termText: string) => {
      if (onSpeakTerm) {
        onSpeakTerm(termText);
      } else {
        speakEnglishTerm(termText);
      }
    },
    [onSpeakTerm]
  );

  const initBoard = useCallback(() => {
    if (mismatchTimerRef.current !== null) {
      window.clearTimeout(mismatchTimerRef.current);
      mismatchTimerRef.current = null;
    }

    const pairs = buildMatchPairs(pool, srsSnapshotRef.current, 6);
    const nextTiles = shuffleArray<MatchTile>(
      pairs.flatMap((item) => [
        {
          tileId: `${item.id}-L`,
          termId: item.id,
          side: 'LEFT',
          text: item.term,
        },
        {
          tileId: `${item.id}-R`,
          termId: item.id,
          side: 'RIGHT',
          text: getMatchRightText(item),
        },
      ])
    );

    submittedRef.current = false;
    startTimeRef.current = performance.now();
    setPairTerms(pairs);
    setTiles(nextTiles);
    setMatchedIds(new Set());
    setMistakeIds(new Set());
    setMistakeCount(0);
    setSelectedTileId(null);
    setMismatchPair(null);
    setElapsedMs(0);
    setClearedMs(null);
    setIsNewBest(false);
    setXpEarned(0);
    setLiveStatus(
      pairs.length >= 2
        ? `Match board ready with ${pairs.length} pairs.`
        : 'Match requires at least 2 unique terms.'
    );
  }, [pool]);

  useEffect(() => {
    const key = `${studySet.id}::${scope}`;
    const prev = lastSeedMetaRef.current;
    const shouldReseed =
      !prev ||
      prev.key !== key ||
      (prev.len === 0 && pool.length > 0) ||
      (!submittedRef.current && prev.len !== pool.length);

    lastSeedMetaRef.current = { key, len: pool.length };
    if (shouldReseed) {
      initBoard();
    }
  }, [studySet.id, scope, pool.length, initBoard]);

  useEffect(() => {
    return () => {
      if (mismatchTimerRef.current !== null) {
        window.clearTimeout(mismatchTimerRef.current);
      }
    };
  }, []);

  // Live stopwatch while board is active
  useEffect(() => {
    if (pairTerms.length < 2 || clearedMs !== null) return;
    const id = window.setInterval(() => {
      setElapsedMs(Math.max(0, Math.round(performance.now() - startTimeRef.current)));
    }, 100);
    return () => window.clearInterval(id);
  }, [pairTerms.length, clearedMs]);

  const handleTileClick = (tile: MatchTile) => {
    if (clearedMs !== null || matchedIds.has(tile.termId)) return;

    // Clear active mismatch highlight immediately so interaction is interruptible
    if (mismatchPair) {
      if (mismatchTimerRef.current !== null) {
        window.clearTimeout(mismatchTimerRef.current);
        mismatchTimerRef.current = null;
      }
      setMismatchPair(null);
    }

    if (selectedTileId === tile.tileId) {
      sfx.click();
      setSelectedTileId(null);
      return;
    }

    if (!selectedTileId) {
      sfx.click();
      setSelectedTileId(tile.tileId);
      return;
    }

    const firstTile = tiles.find((t) => t.tileId === selectedTileId);
    if (!firstTile) {
      setSelectedTileId(tile.tileId);
      return;
    }

    // Same side tap switches selection cleanly
    if (firstTile.side === tile.side) {
      sfx.click();
      setSelectedTileId(tile.tileId);
      return;
    }

    // Check match
    if (firstTile.termId === tile.termId) {
      const nextMatched = new Set(matchedIds);
      nextMatched.add(tile.termId);
      setMatchedIds(nextMatched);
      setSelectedTileId(null);

      if (nextMatched.size === pairTerms.length) {
        const finalMs = Math.max(1, Math.round(performance.now() - startTimeRef.current));
        const prevBest = bestMatchRef.current;
        const beatBest = prevBest === undefined || finalMs < prevBest;
        const computedXp = Math.max(15, pairTerms.length * 6 - mistakeCount * 2);

        setClearedMs(finalMs);
        setElapsedMs(finalMs);
        setIsNewBest(beatBest);
        setXpEarned(computedXp);
        setLiveStatus(`Board cleared in ${formatMatchMs(finalMs)}!`);

        if (!submittedRef.current) {
          submittedRef.current = true;
          const uniqueResults = deduplicateRecallResults(
            pairTerms.map((item) => ({
              termId: item.id,
              correct: !mistakeIds.has(item.id),
            }))
          );
          recordRecallResult(uniqueResults, computedXp, {
            setId: studySet.id,
            ms: finalMs,
          });
        }
      } else {
        sfx.correct();
        setLiveStatus(
          `Pair matched! ${nextMatched.size} of ${pairTerms.length} pairs cleared.`
        );
      }
    } else {
      sfx.error();
      const nextMistakes = new Set(mistakeIds);
      nextMistakes.add(firstTile.termId);
      nextMistakes.add(tile.termId);
      setMistakeIds(nextMistakes);
      setMistakeCount((c) => c + 1);
      setSelectedTileId(null);
      setMismatchPair([firstTile.tileId, tile.tileId]);
      setLiveStatus('Mismatch — try a different pair.');

      mismatchTimerRef.current = window.setTimeout(() => {
        setMismatchPair(null);
        mismatchTimerRef.current = null;
      }, 480);
    }
  };

  if (pairTerms.length < 2) {
    const isStarredEmpty = pool.length === 0 && scope === 'STARRED' && allSetTerms.length > 0;
    const isSetEmpty = allSetTerms.length === 0;

    return (
      <CyberPanel accent="cyan" title="MATCH // SPATIAL GRID" className="mx-auto max-w-3xl">
        <div className="space-y-4 p-6 text-center sm:p-8">
          <Grid2x2 className="mx-auto h-10 w-10 text-[#00F0FF]" />
          <h2 className="hud-display text-xl font-bold text-white">
            {isStarredEmpty
              ? '0 STARRED TERMS IN THIS SET'
              : isSetEmpty
              ? 'NO TERMS IN THIS SET YET'
              : 'MATCH REQUIRES AT LEAST 2 TERMS'}
          </h2>
          <p className="mx-auto max-w-md text-sm text-[#CBD5E1]">
            {isStarredEmpty
              ? `No starred terms in "${studySet.title}". Study all terms in this set or switch to Write mode.`
              : isSetEmpty
              ? `Add at least 2 terms with definitions to "${studySet.title}" to launch Match.`
              : `Currently ${pairTerms.length} unique term with a distinct definition available in "${studySet.title}". Switch to Write mode for 1-term practice or add another term.`}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {pool.length >= 1 && onSwitchMode && (
              <CyberButton
                variant="primary"
                className="min-h-[44px]"
                onClick={() => onSwitchMode('WRITE')}
              >
                <Keyboard className="h-4 w-4" /> SWITCH TO WRITE MODE
              </CyberButton>
            )}
            {scope === 'STARRED' && allSetTerms.length >= 2 && onSwitchScopeAll && (
              <CyberButton variant="cyan" className="min-h-[44px]" onClick={onSwitchScopeAll}>
                <Sparkles className="h-4 w-4" /> STUDY ALL TERMS ({allSetTerms.length})
              </CyberButton>
            )}
            {onOpenAddTerm && (
              <CyberButton variant="cyan" className="min-h-[44px]" onClick={onOpenAddTerm}>
                <Plus className="h-4 w-4" /> + ADD TERM
              </CyberButton>
            )}
            <CyberButton variant="ghost" className="min-h-[44px]" onClick={onExit}>
              <ArrowLeft className="h-4 w-4" /> BACK TO STUDY SET
            </CyberButton>
          </div>
        </div>
      </CyberPanel>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <CyberPanel
        accent="cyan"
        title="MATCH // SPATIAL GRID"
        subtitle={`${studySet.title} • Pair every term with its meaning or formula`}
        className="[&>header>div>div+div]:whitespace-normal [&>header>div>div+div]:overflow-visible [&>header>div>div+div]:[text-overflow:clip] [&>header>div>div+div]:break-words sm:[&>header>div>div+div]:whitespace-nowrap sm:[&>header>div>div+div]:overflow-hidden sm:[&>header>div>div+div]:text-ellipsis"
        rightSlot={
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#00F0FF]/35 bg-[#00F0FF]/10 px-2.5 py-1 tabular-nums text-[#00F0FF]">
              <Timer className="h-3.5 w-3.5" />
              {formatMatchMs(clearedMs ?? elapsedMs)}
            </span>
            <span className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 tabular-nums text-[#F8FAFC]">
              {matchedIds.size} / {pairTerms.length}
            </span>
            {bestMatchMs !== undefined && (
              <span className="hidden items-center gap-1 rounded-lg border border-[#FCEE09]/35 bg-[#FCEE09]/10 px-2.5 py-1 tabular-nums text-[#FCEE09] sm:inline-flex">
                <Trophy className="h-3.5 w-3.5" /> BEST {formatMatchMs(bestMatchMs)}
              </span>
            )}
          </div>
        }
      >
        <div className="space-y-4 p-4 sm:p-5">
          {/* Sub-bar with partial board badge & restart */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#CBD5E1]">
              {pairTerms.length < 6 && (
                <span className="rounded-lg border border-[#FCEE09]/40 bg-[#FCEE09]/10 px-2.5 py-1 text-[#FCEE09] tabular-nums">
                  PARTIAL BOARD ({pairTerms.length}/6 PAIRS)
                </span>
              )}
              <span aria-live="polite" className="text-[#CBD5E1]">
                {liveStatus}
              </span>
            </div>
            <CyberButton variant="ghost" className="min-h-[44px]" onClick={initBoard}>
              <RotateCcw className="h-4 w-4" /> RESTART
            </CyberButton>
          </div>

          {clearedMs !== null ? (
            <motion.div
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_BOUNCE}
              className="spatial-subcard space-y-5 rounded-xl border-[#00FF9F]/45 p-6 text-center"
            >
              <CheckCircle2 className="mx-auto h-11 w-11 text-[#00FF9F]" />
              <div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <h2 className="hud-display text-2xl font-extrabold text-white">
                    GRID CLEARED
                  </h2>
                  {isNewBest && (
                    <span className="rounded-full border border-[#FCEE09]/50 bg-[#FCEE09]/15 px-3 py-0.5 font-mono text-xs font-bold text-[#FCEE09]">
                      NEW PERSONAL BEST
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm text-[#CBD5E1]">
                  All {pairTerms.length} pairs matched and synced to your Recall Telemetry.
                </p>
              </div>

              <div className="mx-auto grid max-w-lg grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
                <div className="spatial-subcard rounded-xl p-3">
                  <div className="font-mono text-[11px] text-[#CBD5E1]">CLEAR TIME</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#00F0FF]">
                    {formatMatchMs(clearedMs)}
                  </div>
                </div>
                <div className="spatial-subcard rounded-xl p-3">
                  <div className="font-mono text-[11px] text-[#CBD5E1]">MISTAKES</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-white">
                    {mistakeCount}
                  </div>
                </div>
                <div className="spatial-subcard rounded-xl p-3">
                  <div className="font-mono text-[11px] text-[#CBD5E1]">XP GAINED</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#FCEE09]">
                    +{xpEarned}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 text-left">
                <div className="font-mono text-[11px] uppercase tracking-wider text-[#00F0FF]">
                  MATCHED TERMS REVIEW
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {pairTerms.map((item) => {
                    const liveItem = allSetTerms.find((t) => t.id === item.id) ?? item;
                    return (
                      <div
                        key={item.id}
                        className="spatial-subcard flex items-start gap-3 rounded-xl p-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="min-w-0 break-words [overflow-wrap:anywhere] font-mono text-xs font-bold text-[#FCEE09]">
                              {liveItem.term}
                            </span>
                            <button
                              type="button"
                              onClick={() => speakTerm(liveItem.term)}
                              aria-label={`Pronounce ${liveItem.term}`}
                              className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/[0.05] text-[#00F0FF] transition-colors hover:border-[#00F0FF]/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                            </button>
                            {onToggleStar && (
                              <button
                                type="button"
                                aria-pressed={Boolean(liveItem.starred)}
                                aria-label={
                                  liveItem.starred
                                    ? `Unstar ${liveItem.term}`
                                    : `Star ${liveItem.term}`
                                }
                                onClick={() => onToggleStar(liveItem.id)}
                                className={`touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                                  liveItem.starred
                                    ? 'border-[#FCEE09]/60 bg-[#FCEE09]/15 text-[#FCEE09]'
                                    : 'border-white/15 bg-white/[0.05] text-[#CBD5E1] hover:text-[#FCEE09]'
                                }`}
                              >
                                <Star
                                  className={`h-3.5 w-3.5 ${liveItem.starred ? 'fill-current' : ''}`}
                                />
                              </button>
                            )}
                          </div>
                          <div className="break-words [overflow-wrap:anywhere] text-xs text-[#F8FAFC]">
                            <MathText
                              text={getTermDefinitionText(liveItem)}
                              className={`${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}
                            />
                          </div>
                          {liveItem.sourceContext && liveItem.sourceContext.trim().length > 0 && (
                            <p className="line-clamp-2 break-words [overflow-wrap:anywhere] text-[11px] italic text-[#CBD5E1]/85">
                              &ldquo;{liveItem.sourceContext}&rdquo;
                            </p>
                          )}
                        </div>
                        {(liveItem.imageId || liveItem.imageUrl) && (
                          <ShardImage
                            imageId={liveItem.imageId}
                            imageUrl={liveItem.imageUrl}
                            alt={liveItem.term}
                            variant="thumb"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap justify-center gap-3">
                <CyberButton variant="primary" className="min-h-[44px]" onClick={initBoard}>
                  <Sparkles className="h-4 w-4" /> PLAY AGAIN
                </CyberButton>
                <CyberButton variant="ghost" className="min-h-[44px]" onClick={onExit}>
                  <ArrowLeft className="h-4 w-4" /> BACK TO STUDY SET
                </CyberButton>
              </div>
            </motion.div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4">
              {tiles.map((tile) => {
                const isMatched = matchedIds.has(tile.termId);
                const isSelected = selectedTileId === tile.tileId;
                const isMismatch =
                  mismatchPair !== null &&
                  (mismatchPair[0] === tile.tileId || mismatchPair[1] === tile.tileId);

                let tileClass =
                  'spatial-subcard border-white/15 hover:border-[#00F0FF]/55 hover:bg-white/[0.08] text-[#F8FAFC]';
                if (isMatched) {
                  tileClass =
                    'pointer-events-none border border-[#00FF9F]/50 bg-[#00FF9F]/[0.10] opacity-30 text-[#00FF9F]';
                } else if (isMismatch) {
                  tileClass =
                    'border border-[#FF003C]/80 bg-[#FF003C]/[0.18] text-[#F8FAFC]';
                } else if (isSelected) {
                  tileClass =
                    'border border-[#00F0FF]/80 bg-[#00F0FF]/[0.16] shadow-[0_0_16px_rgba(0,240,255,0.20)] text-white';
                }

                return (
                  <motion.button
                    key={tile.tileId}
                    type="button"
                    data-match-tile="true"
                    disabled={isMatched}
                    aria-pressed={isSelected}
                    onClick={() => handleTileClick(tile)}
                    whileTap={isMatched || prefersReduced ? undefined : TAP_SCALE}
                    transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                    className={`touch-manipulation flex min-h-[96px] w-full min-w-0 cursor-pointer flex-col justify-between overflow-hidden rounded-xl p-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${tileClass}`}
                  >
                    <div className="flex w-full items-center justify-between gap-2 font-mono text-[10px]">
                      <span
                        className={
                          tile.side === 'LEFT' ? 'text-[#FCEE09]' : 'text-[#00F0FF]'
                        }
                      >
                        {tile.side === 'LEFT' ? 'TERM' : 'MEANING'}
                      </span>
                      {isMatched && <CheckCircle2 className="h-3.5 w-3.5 text-[#00FF9F]" />}
                    </div>

                    <div className={`my-auto pt-1 ${KATEX_SAFE_WRAPPER} break-words [overflow-wrap:anywhere]`}>
                      <MathText
                        text={tile.text}
                        className={`break-words [overflow-wrap:anywhere] text-xs leading-snug sm:text-sm ${
                          tile.side === 'LEFT' ? 'font-bold text-[#FCEE09]' : 'font-medium text-[#F8FAFC]'
                        }`}
                      />
                    </div>
                  </motion.button>
                );
              })}
            </div>
          )}
        </div>
      </CyberPanel>
    </div>
  );
}
