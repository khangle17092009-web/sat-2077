import type { ShardSrsState, SrsRating } from '../types/sat';

export function createInitialSrsState(): ShardSrsState {
  return {
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    lapses: 0,
    dueDate: new Date().toISOString(),
  };
}

/**
 * Pure SM-2 Spaced Repetition calculation.
 * Returns the updated SRS state for a memory shard.
 */
export function rateShard(current: ShardSrsState | undefined, rating: SrsRating): ShardSrsState {
  const prev = current ?? createInitialSrsState();
  const now = new Date();

  let ease = prev.easeFactor;
  let reps = prev.repetitions;
  let interval = prev.intervalDays;
  let lapses = prev.lapses;

  // Map rating to SM-2 quality q in [1, 3, 4, 5]
  const q = rating === 'AGAIN' ? 1 : rating === 'HARD' ? 3 : rating === 'GOOD' ? 4 : 5;

  if (q < 3) {
    reps = 0;
    interval = 0; // re-queue immediately / same session (1 minute)
    lapses += 1;
  } else {
    if (reps === 0) {
      interval = rating === 'HARD' ? 0.5 : rating === 'GOOD' ? 1 : 4;
    } else if (reps === 1) {
      interval = rating === 'HARD' ? 2 : rating === 'GOOD' ? 6 : 8;
    } else {
      const mult = rating === 'HARD' ? 1.2 : rating === 'EASY' ? 1.3 : 1;
      interval = Math.max(1, Math.round(interval * ease * mult));
    }
    reps += 1;
  }

  // Update ease factor using standard SM-2 formula
  ease = ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  if (ease < 1.3) ease = 1.3;

  const dueMs =
    interval === 0
      ? now.getTime() + 60 * 1000 // 1 min for AGAIN
      : now.getTime() + interval * 24 * 60 * 60 * 1000;

  return {
    easeFactor: Number(ease.toFixed(2)),
    intervalDays: interval,
    repetitions: reps,
    lapses,
    dueDate: new Date(dueMs).toISOString(),
    lastReviewedAt: now.toISOString(),
  };
}

export function previewNextIntervalLabel(
  current: ShardSrsState | undefined,
  rating: SrsRating
): string {
  const next = rateShard(current, rating);
  if (next.intervalDays === 0) return '< 1m';
  if (next.intervalDays < 1) return `${Math.round(next.intervalDays * 24)}h`;
  if (next.intervalDays === 1) return '1d';
  if (next.intervalDays < 30) return `${next.intervalDays}d`;
  const months = Math.round(next.intervalDays / 30);
  return `${months}mo`;
}

export function isShardDue(state: ShardSrsState | undefined, nowMs = Date.now()): boolean {
  if (!state) return true; // unseen cards are ready to learn
  return new Date(state.dueDate).getTime() <= nowMs;
}
