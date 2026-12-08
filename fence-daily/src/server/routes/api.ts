import { Hono } from 'hono';
import type { Context as HonoContext } from 'hono';
import { context, reddit } from '@devvit/web/server';
import { computeStats, getToday, shareText } from '../../shared/fence';
import type { History } from '../../shared/fence';
import { parseDay } from '../../shared/crowd';
import type {
  CommentResponse,
  CrowdResponse,
  ErrorResponse,
  InitResponse,
  ResultResponse,
} from '../../shared/api';
import {
  claimComment,
  getDayScores,
  readCrowd,
  readHistory,
  recordResult,
  releaseComment,
  saveDays,
} from '../core/store';

export const api = new Hono();

const fail = (c: HonoContext, message: string, status: 400 | 401 | 500 = 400) =>
  c.json<ErrorResponse>({ status: 'error', message }, status);

/** Results are accepted for today, and for yesterday just after midnight. */
const isOpenDay = (dayNum: unknown): dayNum is number => {
  const today = getToday().dayNum;
  return dayNum === today || dayNum === today - 1;
};

const readBody = async (c: HonoContext): Promise<Record<string, unknown>> => {
  try {
    const body: unknown = await c.req.json();
    return typeof body === 'object' && body !== null ? { ...body } : {};
  } catch {
    return {};
  }
};

/** Finished days from the client, for carrying an existing streak over. */
const parseHistory = (v: unknown, today: number): History => {
  const out: History = {};
  if (typeof v !== 'object' || v === null) return out;
  for (const [day, scores] of Object.entries(v).slice(-400)) {
    const d = Number(day);
    if (!Number.isInteger(d) || d < 1 || d > today) continue;
    const parsed = parseDay(scores);
    if (parsed) out[d] = parsed;
  }
  return out;
};

/** Set "Fence streak: N" flair. Needs the app to be a mod with flair rights. */
const setStreakFlair = async (username: string, streak: number) => {
  try {
    await reddit.setUserFlair({
      subredditName: context.subredditName,
      username,
      text: `Fence streak: ${streak}`,
    });
  } catch (error) {
    console.log(`Streak flair not set for u/${username}: ${String(error)}`);
  }
};

api.get('/init', async (c) => {
  const { userId, username } = context;
  try {
    const history = userId ? await readHistory(userId) : {};
    return c.json<InitResponse>({
      type: 'init',
      username: userId
        ? (username ?? (await reddit.getCurrentUsername()) ?? null)
        : null,
      history,
    });
  } catch (error) {
    console.error('API init error:', error);
    return fail(c, 'Could not load your saved games', 500);
  }
});

api.get('/crowd', async (c) => {
  const dayNum = Number(c.req.query('day'));
  if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > getToday().dayNum)
    return fail(c, 'Unknown day');
  const crowd = await readCrowd(dayNum, context.userId);
  return c.json<CrowdResponse>({ type: 'crowd', crowd });
});

api.post('/result', async (c) => {
  const body = await readBody(c);
  const { dayNum } = body;
  if (!isOpenDay(dayNum)) return fail(c, 'That day is closed');
  const scores = parseDay(body.scores);
  if (!scores) return fail(c, 'Finish all three fences first');

  const { userId, username } = context;
  await recordResult(dayNum, scores, userId);

  if (userId) {
    const today = getToday().dayNum;
    await saveDays(userId, {
      ...parseHistory(body.history, today),
      [dayNum]: scores,
    });
    if (username) {
      const history = await readHistory(userId);
      await setStreakFlair(username, computeStats(history, today).streak);
    }
  }

  const crowd = await readCrowd(dayNum, userId);
  return c.json<ResultResponse>({ type: 'result', crowd });
});

api.post('/comment', async (c) => {
  const { userId, username, postId } = context;
  if (!userId || !username) return fail(c, 'Log in to comment', 401);
  if (!postId) return fail(c, 'No post to comment on');
  const { dayNum } = await readBody(c);
  if (typeof dayNum !== 'number' || !Number.isInteger(dayNum))
    return fail(c, 'Unknown day');

  // Only ever the score line, built from the saved result, never the words.
  const scores = await getDayScores(userId, dayNum);
  if (!scores) return fail(c, 'Finish all three fences first');
  if (!(await claimComment(dayNum, userId)))
    return c.json<CommentResponse>({
      type: 'comment',
      status: 'already',
      as: null,
    });

  const line = shareText(dayNum, scores).replace('\n', '  \n');
  try {
    await reddit.submitComment({ id: postId, text: line, runAs: 'USER' });
    return c.json<CommentResponse>({
      type: 'comment',
      status: 'posted',
      as: 'user',
    });
  } catch (error) {
    console.log(`Comment as user failed, posting as app: ${String(error)}`);
  }
  try {
    await reddit.submitComment({
      id: postId,
      text: `u/${username}: ${line}`,
      runAs: 'APP',
    });
    return c.json<CommentResponse>({
      type: 'comment',
      status: 'posted',
      as: 'app',
    });
  } catch (error) {
    console.error('Comment failed:', error);
    await releaseComment(dayNum, userId);
    return fail(c, "Couldn't post your comment", 500);
  }
});
