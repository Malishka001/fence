import { redis } from '@devvit/web/server';
import { MISS_SCORE, SLOTS, dayTotal } from '../../shared/fence';
import type { DayScores, History } from '../../shared/fence';
import type { Crowd } from '../../shared/api';
import {
  BARS,
  MAX_TOTAL,
  barIndex,
  emptyCrowd,
  parseDay,
} from '../../shared/crowd';

/** Crowd keys live a while past their day so late viewers still see them. */
const CROWD_TTL_S = 45 * 86400;

const k = {
  dist: (d: number) => `crowd:${d}:dist`,
  totals: (d: number) => `crowd:${d}:totals`,
  /** userId -> day total, for logged-in de-duplication. */
  seen: (d: number) => `crowd:${d}:seen`,
  history: (userId: string) => `user:${userId}:history`,
  comment: (d: number, userId: string) => `comment:${d}:${userId}`,
};

const toInt = (v: string | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const readCrowd = async (
  dayNum: number,
  userId: string | undefined
): Promise<Crowd> => {
  const [dist, totals, mine] = await Promise.all([
    redis.hGetAll(k.dist(dayNum)),
    redis.hGetAll(k.totals(dayNum)),
    userId ? redis.hGet(k.seen(dayNum), userId) : Promise.resolve(undefined),
  ]);
  const c = emptyCrowd(dayNum);
  for (const s of SLOTS) {
    for (let i = 0; i < BARS; i++) c.dist[s][i] = toInt(dist[`${s}:${i}`]);
  }
  for (let t = 0; t <= MAX_TOTAL; t++) c.totals[t] = toInt(totals[String(t)]);
  c.players = c.totals.reduce((a, n) => a + n, 0);
  c.counted = mine !== undefined;
  return c;
};

/**
 * Count a finished day once. Logged-in players are de-duplicated by user id;
 * logged-out players can't be, so the client only sends once per device.
 * Returns true when this call added the result.
 */
export const recordResult = async (
  dayNum: number,
  scores: DayScores,
  userId: string | undefined
): Promise<boolean> => {
  const total = dayTotal(scores);
  if (userId) {
    const added = await redis.hSetNX(k.seen(dayNum), userId, String(total));
    if (!added) return false;
  }
  await Promise.all([
    ...SLOTS.map((s) =>
      redis.hIncrBy(
        k.dist(dayNum),
        `${s}:${barIndex(scores[s] ?? MISS_SCORE)}`,
        1
      )
    ),
    redis.hIncrBy(k.totals(dayNum), String(total), 1),
  ]);
  await Promise.all([
    redis.expire(k.dist(dayNum), CROWD_TTL_S),
    redis.expire(k.totals(dayNum), CROWD_TTL_S),
    redis.expire(k.seen(dayNum), CROWD_TTL_S),
  ]);
  return true;
};

export const readHistory = async (userId: string): Promise<History> => {
  const raw = await redis.hGetAll(k.history(userId));
  const out: History = {};
  for (const [day, json] of Object.entries(raw)) {
    const d = Number(day);
    if (!Number.isInteger(d)) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      continue;
    }
    const scores = parseDay(parsed);
    if (scores) out[d] = scores;
  }
  return out;
};

/** Save finished days the server doesn't have yet. The first result for a day wins. */
export const saveDays = async (userId: string, days: History) => {
  await Promise.all(
    Object.entries(days).map(([day, scores]) =>
      redis.hSetNX(k.history(userId), day, JSON.stringify(scores))
    )
  );
};

/** Claim today's comment for this player. False if they already posted one. */
export const claimComment = async (dayNum: number, userId: string) =>
  Boolean(
    await redis.set(k.comment(dayNum, userId), '1', {
      nx: true,
      expiration: new Date(Date.now() + 3 * 864e5),
    })
  );

export const releaseComment = async (dayNum: number, userId: string) => {
  await redis.del(k.comment(dayNum, userId));
};

export const getDayScores = async (
  userId: string,
  dayNum: number
): Promise<DayScores | null> => {
  const json = await redis.hGet(k.history(userId), String(dayNum));
  if (!json) return null;
  try {
    return parseDay(JSON.parse(json));
  } catch {
    return null;
  }
};
