import { SLOTS } from '../shared/fence';
import type { DayScores, History } from '../shared/fence';
import type { CommentResponse, Crowd } from '../shared/api';
import { BARS, parseDay } from '../shared/crowd';

/** Calls to the app's own server. Every call fails soft: the game never needs them. */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

const isCounts = (v: unknown, len: number): v is number[] =>
  Array.isArray(v) &&
  v.length === len &&
  v.every((n) => typeof n === 'number' && Number.isFinite(n));

const parseCrowd = (v: unknown): Crowd | null => {
  if (!isRecord(v) || !isRecord(v.dist)) return null;
  const { dayNum, players, totals, counted, dist } = v;
  if (typeof dayNum !== 'number' || typeof players !== 'number') return null;
  if (!Array.isArray(totals) || !isCounts(totals, totals.length)) return null;
  const dawn = dist.dawn;
  const noon = dist.noon;
  const dusk = dist.dusk;
  if (!isCounts(dawn, BARS) || !isCounts(noon, BARS) || !isCounts(dusk, BARS))
    return null;
  return {
    dayNum,
    players,
    totals,
    counted: counted === true,
    dist: { dawn, noon, dusk },
  };
};

const parseHistory = (v: unknown): History => {
  const out: History = {};
  if (!isRecord(v)) return out;
  for (const [k, day] of Object.entries(v)) {
    const d = Number(k);
    const scores = parseDay(day);
    if (Number.isInteger(d) && scores) out[d] = scores;
  }
  return out;
};

const call = async (
  path: string,
  body?: unknown
): Promise<Record<string, unknown>> => {
  const res = await fetch(
    `/api/${path}`,
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
  );
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok || !isRecord(json)) {
    const msg =
      isRecord(json) && typeof json.message === 'string'
        ? json.message
        : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return json;
};

export type Me = { username: string | null; history: History };

export const fetchMe = async (): Promise<Me> => {
  const json = await call('init');
  return {
    username: typeof json.username === 'string' ? json.username : null,
    history: parseHistory(json.history),
  };
};

export const fetchCrowd = async (dayNum: number): Promise<Crowd | null> =>
  parseCrowd((await call(`crowd?day=${dayNum}`)).crowd);

export const sendResult = async (
  dayNum: number,
  scores: DayScores,
  history: History
): Promise<Crowd | null> =>
  parseCrowd((await call('result', { dayNum, scores, history })).crowd);

export const postComment = async (
  dayNum: number
): Promise<Pick<CommentResponse, 'status' | 'as'>> => {
  const json = await call('comment', { dayNum });
  return {
    status: json.status === 'already' ? 'already' : 'posted',
    as: json.as === 'user' || json.as === 'app' ? json.as : null,
  };
};

/** Finished days only: what the server keeps for a logged-in player. */
export const finishedDays = (h: History): History => {
  const out: History = {};
  for (const [k, day] of Object.entries(h)) {
    const scores = parseDay(day);
    if (scores) out[Number(k)] = scores;
  }
  return out;
};

/** Server days fill in what this device is missing; local results win a clash. */
export const mergeHistory = (local: History, server: History): History => {
  const out: History = { ...local };
  for (const [k, day] of Object.entries(server)) {
    const d = Number(k);
    const mine = out[d] ?? {};
    const merged: DayScores = { ...day };
    for (const s of SLOTS) {
      const n = mine[s];
      if (n !== undefined) merged[s] = n;
    }
    out[d] = merged;
  }
  return out;
};
