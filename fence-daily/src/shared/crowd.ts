import { MAX_GUESSES, MISS_SCORE, SLOTS, isDayDone } from './fence';
import type { DayScores } from './fence';
import type { Crowd } from './api';

/** Bars in a guess distribution: 1–6, then X. */
export const BARS = MAX_GUESSES + 1;
export const BAR_LABELS: readonly string[] = [
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  'X',
];
/** Highest possible day total: three misses. */
export const MAX_TOTAL = MISS_SCORE * SLOTS.length;

/** Index of a fence score's bar: 0–5 for 1–6 guesses, 6 for a miss. */
export const barIndex = (score: number) => Math.min(score, MISS_SCORE) - 1;

export const isScore = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MISS_SCORE;

/** A finished day's scores, or null if anything is missing or out of range. */
export const parseDay = (v: unknown): DayScores | null => {
  if (typeof v !== 'object' || v === null) return null;
  const out: DayScores = {};
  for (const s of SLOTS) {
    const n: unknown = Reflect.get(v, s);
    if (!isScore(n)) return null;
    out[s] = n;
  }
  return isDayDone(out) ? out : null;
};

export const emptyCrowd = (dayNum: number): Crowd => ({
  dayNum,
  players: 0,
  dist: {
    dawn: Array<number>(BARS).fill(0),
    noon: Array<number>(BARS).fill(0),
    dusk: Array<number>(BARS).fill(0),
  },
  totals: Array<number>(MAX_TOTAL + 1).fill(0),
  counted: false,
});

/** Average day total across players, or null before anyone has finished. */
export const crowdAverage = (c: Crowd): number | null => {
  if (!c.players) return null;
  const sum = c.totals.reduce((a, n, total) => a + n * total, 0);
  return sum / c.players;
};

/**
 * Share of the other players who used more guesses today (0–100),
 * or null when nobody else has finished.
 */
export const betterThan = (
  c: Crowd,
  myTotal: number,
  counted: boolean
): number | null => {
  const others = c.players - (counted ? 1 : 0);
  if (others <= 0) return null;
  const worse = c.totals.reduce(
    (a, n, total) => (total > myTotal ? a + n : a),
    0
  );
  return Math.round((Math.min(worse, others) / others) * 100);
};
