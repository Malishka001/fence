export const WORDS = [
  'PLANET', 'GARDEN', 'WINTER', 'CASTLE', 'MONKEY', 'BRIDGE', 'PILLOW', 'ROCKET',
  'VELVET', 'HAMMER', 'CLOCK', 'GOOSE', 'BRIBE', 'GECKO', 'CROOK', 'DROOP',
  'SCOOP', 'COCOA', 'PROBE', 'BOUGH', 'SCOUR', 'OCCUR', 'COCOON', 'GOSSIP',
  'BOBBED', 'PREFER', 'REBORN', 'DEFER', 'OBOES', 'COGS',
];

/** Puzzle #1 is 1 Dec 2026 (UTC). A new puzzle starts at midnight UTC for everyone. */
const LAUNCH = Date.UTC(2026, 11, 1);

export type Today = {
  date: Date;
  dayNum: number;
  dailyIdx: number;
  word: string;
  label: string;
};

export const getToday = (now: Date = new Date()): Today => {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = Math.round((date.getTime() - LAUNCH) / 864e5) + 1;
  const n = WORDS.length;
  const dailyIdx = (((dayNum - 1) % n) + n) % n;
  return {
    date,
    dayNum,
    dailyIdx,
    word: WORDS[dailyIdx] ?? 'FENCE',
    label: date.toLocaleDateString(undefined, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }),
  };
};

/** Milliseconds until the next UTC midnight. */
export const msToNextPuzzle = (now: Date = new Date()): number =>
  Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime();
