import { EASY_WORDS, HARD_WORDS, MEDIUM_WORDS } from './words';

/**
 * The day's three fences: Easy, Medium and Hard. The keys are the original
 * dawn/noon/dusk ids, kept because saved games and crowd counts use them; they
 * also pick each fence's lighting scene.
 */
export type Slot = 'dawn' | 'noon' | 'dusk';

export type FenceSpec = {
  slot: Slot;
  name: string;
  len: number;
  /** Share of the letter height visible at the start. */
  start: number;
  /** How much each miss lowers the fence. */
  step: number;
  words: readonly string[];
};

export const SLOTS: readonly Slot[] = ['dawn', 'noon', 'dusk'];

const SPECS: Record<Slot, FenceSpec> = {
  dawn: {
    slot: 'dawn',
    name: 'Easy',
    len: 5,
    start: 0.28,
    step: 0.1,
    words: EASY_WORDS,
  },
  noon: {
    slot: 'noon',
    name: 'Medium',
    len: 6,
    start: 0.25,
    step: 0.09,
    words: MEDIUM_WORDS,
  },
  dusk: {
    slot: 'dusk',
    name: 'Hard',
    len: 7,
    start: 0.22,
    step: 0.08,
    words: HARD_WORDS,
  },
};

/** The day's three fences, in play order. Each one is harder. */
export const FENCES: readonly FenceSpec[] = SLOTS.map((s) => SPECS[s]);

export const MAX_GUESSES = 6;
/** A missed fence counts as this many guesses in the daily score. */
export const MISS_SCORE = 7;

export const specFor = (slot: Slot): FenceSpec => SPECS[slot];

/** Puzzle #1 is 1 Dec 2026 (UTC). New fences start at midnight UTC for everyone. */
const LAUNCH = Date.UTC(2026, 11, 1);

/** Day n plays word n of each list; the lists are longer than a year. */
export const wordFor = (spec: FenceSpec, dayNum: number): string => {
  const n = spec.words.length;
  return spec.words[(((dayNum - 1) % n) + n) % n] ?? 'FENCE';
};

export type Today = {
  dayNum: number;
  label: string;
  words: Record<Slot, string>;
};

export const getToday = (now: Date = new Date()): Today => {
  const date = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const dayNum = Math.round((date.getTime() - LAUNCH) / 864e5) + 1;
  return {
    dayNum,
    label: date.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }),
    words: {
      dawn: wordFor(SPECS.dawn, dayNum),
      noon: wordFor(SPECS.noon, dayNum),
      dusk: wordFor(SPECS.dusk, dayNum),
    },
  };
};

/** Milliseconds until the next UTC midnight. */
export const msToNextPuzzle = (now: Date = new Date()): number =>
  Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) -
  now.getTime();

/** Guesses used on one fence: 1–6 when solved, MISS_SCORE when missed. */
export type DayScores = Partial<Record<Slot, number>>;

export const isMiss = (score: number) => score >= MISS_SCORE;

/** "2/6", or "X/6" for a miss. */
export const scoreLabel = (score: number) =>
  `${isMiss(score) ? 'X' : score}/${MAX_GUESSES}`;

export const isDayDone = (d: DayScores) =>
  SLOTS.every((s) => d[s] !== undefined);

export const dayTotal = (d: DayScores) =>
  SLOTS.reduce((sum, s) => sum + (d[s] ?? 0), 0);

/** Fence #9 · 9 guesses / Easy 2/6 · Medium 3/6 · Hard 4/6 */
export const shareText = (dayNum: number, d: DayScores) =>
  `Fence #${dayNum} · ${dayTotal(d)} guesses\n` +
  FENCES.map((f) => `${f.name} ${scoreLabel(d[f.slot] ?? MISS_SCORE)}`).join(
    ' · '
  );

// ---------- stats ----------

/** Results by day number. */
export type History = Record<number, DayScores>;

export type FenceRate = { played: number; wins: number };

export type Stats = {
  daysPlayed: number;
  streak: number;
  bestStreak: number;
  /** Average daily score over finished days; null before the first one. */
  average: number | null;
  perFence: Record<Slot, FenceRate>;
};

/** A day counts towards streaks once all three fences are played. */
export const computeStats = (history: History, today: number): Stats => {
  const done = Object.keys(history)
    .map(Number)
    .filter((d) => {
      const day = history[d];
      return day !== undefined && isDayDone(day);
    })
    .sort((a, b) => a - b);

  let best = 0;
  let run = 0;
  let prev: number | null = null;
  for (const d of done) {
    run = prev !== null && d === prev + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  // The current streak survives until today's fences are over.
  const last = done[done.length - 1];
  const streak = last !== undefined && last >= today - 1 ? run : 0;

  const perFence: Record<Slot, FenceRate> = {
    dawn: { played: 0, wins: 0 },
    noon: { played: 0, wins: 0 },
    dusk: { played: 0, wins: 0 },
  };
  for (const day of Object.values(history)) {
    for (const s of SLOTS) {
      const score = day[s];
      if (score === undefined) continue;
      perFence[s].played += 1;
      if (!isMiss(score)) perFence[s].wins += 1;
    }
  }

  const totals = done.map((d) => dayTotal(history[d] ?? {}));
  return {
    daysPlayed: done.length,
    streak,
    bestStreak: best,
    average: totals.length
      ? totals.reduce((a, b) => a + b, 0) / totals.length
      : null,
    perFence,
  };
};
