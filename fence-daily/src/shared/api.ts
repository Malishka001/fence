import type { DayScores, History, Slot } from './fence';

/** Who is playing, and what the server already knows about them. */
export type InitResponse = {
  type: 'init';
  /** Null when logged out. */
  username: string | null;
  /** The player's saved days (logged in only; empty when logged out). */
  history: History;
};

/**
 * Today's crowd for one day.
 * `dist[slot]` has 7 counts: guesses 1–6, then X (missed).
 * `totals` counts players by day total (3–21 guesses), index = total.
 */
export type Crowd = {
  dayNum: number;
  players: number;
  dist: Record<Slot, number[]>;
  totals: number[];
  /** True when this player's result is already in the counts. */
  counted: boolean;
};

export type CrowdResponse = { type: 'crowd'; crowd: Crowd };

export type ResultRequest = {
  dayNum: number;
  scores: DayScores;
  /** Finished days the device knows of, so a logged-in streak carries over. */
  history?: History;
};

export type ResultResponse = { type: 'result'; crowd: Crowd };

export type CommentRequest = { dayNum: number };

export type CommentResponse = {
  type: 'comment';
  status: 'posted' | 'already';
  /** Who posted it: the player's own account, or the app with a u/ prefix. */
  as: 'user' | 'app' | null;
};

export type ErrorResponse = { status: 'error'; message: string };
