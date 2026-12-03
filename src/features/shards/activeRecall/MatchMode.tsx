import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  CheckCircle2,
  Grid2x2,
  Plus,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
} from 'lucide-react';
import { useApp } from '../../../store/AppContext';
import { sfx } from '../../../lib/sfx';
import { SPRING_BOUNCE, SPRING_UI, TAP_SCALE } from '../../../lib/motion';
import { CyberPanel } from '../../../components/ui/CyberPanel';
import { CyberButton } from '../../../components/ui/CyberButton';
import { MathText } from '../../../components/ui/MathText';
import type { MemoryShard } from '../../../types/sat';
import { ShardImage } from '../ShardImage';
import {
  buildMatchPairs,
  deduplicateRecallResults,
  formatMatchMs,
  getMatchRightText,
  KATEX_SAFE_WRAPPER,
  shuffleArray,
  type RecallModeCommonProps,
} from './recallUtils';

interface MatchTile {
  tileId: string;
  shardId: string;
  side: 'LEFT' | 'RIGHT';
  text: string;
  tierLabel: string;
}

export function MatchMode({
  tier,
  scope,
  pool,
  tierShards,
  onExit,
  onSwitchScopeAll,
  onOpenCreateCustom,
  onSwitchTier,
}: RecallModeCommonProps) {
  const { state, recordRecallResult } = useApp();
  const prefersReduced = useReducedMotion() ?? false;

  const [pairShards, setPairShards] = useState<MemoryShard[]>([]);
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

  const bestMatchMs = state.profile.recallStats?.bestMatchMsByTier?.[tier];
  const bestMatchRef = useRef<number | undefined>(bestMatchMs);
  bestMatchRef.current = bestMatchMs;

  const initBoard = useCallback(() => {
    if (mismatchTimerRef.current !== null) {
      window.clearTimeout(mismatchTimerRef.current);
      mismatchTimerRef.current = null;
    }

    const pairs = buildMatchPairs(pool, srsSnapshotRef.current, 6);
    const nextTiles = shuffleArray<MatchTile>(
      pairs.flatMap((shard) => [
        {
          tileId: `${shard.id}-L`,
          shardId: shard.id,
          side: 'LEFT',
          text: shard.front,
          tierLabel: shard.tier,
        },
        {
          tileId: `${shard.id}-R`,
          shardId: shard.id,
          side: 'RIGHT',
          text: getMatchRightText(shard),
          tierLabel: shard.tier,
        },
      ])
    );

    submittedRef.current = false;
    startTimeRef.current = performance.now();
    setPairShards(pairs);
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
        : 'Need at least 2 unique shards to launch Match.'
    );
  }, [pool]);

  useEffect(() => {
    const key = `${tier}::${scope}`;
    const prev = lastSeedMetaRef.current;
    const shouldReseed =
      !prev ||
      prev.key !== key ||
      (prev.len === 0 && pool.length > 0) ||
      (tier === 'CUSTOM' && !submittedRef.current && prev.len !== pool.length);

    lastSeedMetaRef.current = { key, len: pool.length };
    if (shouldReseed) {
      initBoard();
    }
  }, [tier, scope, pool.length, initBoard]);

  useEffect(() => {
    return () => {
      if (mismatchTimerRef.current !== null) {
        window.clearTimeout(mismatchTimerRef.current);
      }
    };
  }, []);

  // Live stopwatch while board is active
  useEffect(() => {
    if (pairShards.length < 2 || clearedMs !== null) return;
    const id = window.setInterval(() => {
      setElapsedMs(Math.max(0, Math.round(performance.now() - startTimeRef.current)));
    }, 100);
    return () => window.clearInterval(id);
  }, [pairShards.length, clearedMs]);

  const handleTileClick = (tile: MatchTile) => {
    if (clearedMs !== null || matchedIds.has(tile.shardId)) return;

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
    if (firstTile.shardId === tile.shardId) {
      const nextMatched = new Set(matchedIds);
      nextMatched.add(tile.shardId);
      setMatchedIds(nextMatched);
      setSelectedTileId(null);

      if (nextMatched.size === pairShards.length) {
        const finalMs = Math.max(1, Math.round(performance.now() - startTimeRef.current));
        const prevBest = bestMatchRef.current;
        const beatBest = prevBest === undefined || finalMs < prevBest;
        const computedXp = Math.max(15, pairShards.length * 6 - mistakeCount * 2);

        setClearedMs(finalMs);
        setElapsedMs(finalMs);
        setIsNewBest(beatBest);
        setXpEarned(computedXp);
        setLiveStatus(`Board cleared in ${formatMatchMs(finalMs)}!`);

        if (!submittedRef.current) {
          submittedRef.current = true;
          const uniqueResults = deduplicateRecallResults(
            pairShards.map((s) => ({
              shardId: s.id,
              correct: !mistakeIds.has(s.id),
            }))
          );
          recordRecallResult(uniqueResults, computedXp, { tier, ms: finalMs });
        }
      } else {
        sfx.correct();
        setLiveStatus(
          `Pair matched! ${nextMatched.size} of ${pairShards.length} pairs cleared.`
        );
      }
    } else {
      sfx.error();
      const nextMistakes = new Set(mistakeIds);
      nextMistakes.add(firstTile.shardId);
      nextMistakes.add(tile.shardId);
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

  if (pairShards.length < 2) {
    return (
      <CyberPanel accent="cyan" title="MATCH // SPATIAL GRID" className="mx-auto max-w-3xl">
        <div className="space-y-4 p-6 text-center sm:p-8">
          <Grid2x2 className="mx-auto h-10 w-10 text-[#00F0FF]" />
          <h2 className="hud-display text-xl font-bold text-white">
            {pool.length === 0 && scope === 'DUE'
              ? `0 DUE SHARDS IN ${tier}`
              : `MATCH REQUIRES AT LEAST 2 UNIQUE SHARDS`}
          </h2>
          <p className="mx-auto max-w-md text-sm text-[#CBD5E1]">
            {pool.length === 0 && scope === 'DUE'
              ? 'Your due queue is empty for this deck. Switch scope to Study All cards or choose another deck.'
              : `Currently ${pairShards.length} unique shard available in this selection. Add another custom shard or switch decks.`}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {scope === 'DUE' && tierShards.length >= 2 && onSwitchScopeAll && (
              <CyberButton variant="primary" className="min-h-[44px]" onClick={onSwitchScopeAll}>
                <Sparkles className="h-4 w-4" /> STUDY ALL ({tierShards.length})
              </CyberButton>
            )}
            {tier === 'CUSTOM' && onOpenCreateCustom && (
              <CyberButton variant="primary" className="min-h-[44px]" onClick={onOpenCreateCustom}>
                <Plus className="h-4 w-4" /> CREATE CUSTOM SHARD
              </CyberButton>
            )}
            {onSwitchTier && (
              <CyberButton
                variant="cyan"
                className="min-h-[44px]"
                onClick={() => onSwitchTier('FOUNDATION')}
              >
                SWITCH TO FOUNDATION
              </CyberButton>
            )}
            <CyberButton variant="ghost" className="min-h-[44px]" onClick={onExit}>
              BACK TO DECKS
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
        subtitle={`${tier} • Pair every term with its meaning or formula`}
        rightSlot={
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#00F0FF]/35 bg-[#00F0FF]/10 px-2.5 py-1 tabular-nums text-[#00F0FF]">
              <Timer className="h-3.5 w-3.5" />
              {formatMatchMs(clearedMs ?? elapsedMs)}
            </span>
            <span className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 tabular-nums text-[#F8FAFC]">
              {matchedIds.size} / {pairShards.length}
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
              {pairShards.length < 6 && (
                <span className="rounded-lg border border-[#FCEE09]/40 bg-[#FCEE09]/10 px-2.5 py-1 text-[#FCEE09] tabular-nums">
                  PARTIAL BOARD ({pairShards.length}/6 PAIRS)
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
                  All {pairShards.length} pairs matched and synced to your Recall Telemetry.
                </p>
              </div>

              <div className="mx-auto grid max-w-lg grid-cols-3 gap-3">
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

              {pairShards.some(
                (s) => Boolean(s.imageId || s.imageUrl || (s.sourceContext && s.sourceContext.trim()))
              ) && (
                <div className="space-y-2.5 text-left">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[#00F0FF]">
                    MATCHED SHARDS REVIEW
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {pairShards.map((shard) => (
                      <div
                        key={shard.id}
                        className="spatial-subcard flex items-start gap-3 rounded-xl p-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="font-mono text-xs font-bold text-[#FCEE09]">
                            {shard.front}
                          </div>
                          <div className="text-xs text-[#F8FAFC]">
                            <MathText text={shard.backMeaning} className={KATEX_SAFE_WRAPPER} />
                          </div>
                          {shard.sourceContext && shard.sourceContext.trim().length > 0 && (
                            <p className="line-clamp-2 text-[11px] italic text-[#CBD5E1]/85">
                              &ldquo;{shard.sourceContext}&rdquo;
                            </p>
                          )}
                        </div>
                        {(shard.imageId || shard.imageUrl) && (
                          <ShardImage
                            imageId={shard.imageId}
                            imageUrl={shard.imageUrl}
                            alt={shard.front}
                            variant="thumb"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap justify-center gap-3">
                <CyberButton variant="primary" className="min-h-[44px]" onClick={initBoard}>
                  <Sparkles className="h-4 w-4" /> PLAY AGAIN
                </CyberButton>
                <CyberButton variant="ghost" className="min-h-[44px]" onClick={onExit}>
                  BACK TO DECKS
                </CyberButton>
              </div>
            </motion.div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4">
              {tiles.map((tile) => {
                const isMatched = matchedIds.has(tile.shardId);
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

                    <div className={`my-auto pt-1 ${KATEX_SAFE_WRAPPER}`}>
                      <MathText
                        text={tile.text}
                        className={`text-xs leading-snug sm:text-sm ${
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
