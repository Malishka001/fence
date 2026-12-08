import { Hono } from 'hono';
import type { TaskResponse } from '@devvit/web/server';
import { getToday } from '../../shared/fence';
import { createDailyPost } from '../core/post';

export const scheduler = new Hono();

/** Cron at 00:00 UTC: post the new day's fences. */
scheduler.post('/daily-post', async (c) => {
  // A minute's grace, so a run that fires a moment early still posts the new day.
  const { dayNum } = getToday(new Date(Date.now() + 60_000));
  try {
    const post = await createDailyPost(dayNum);
    console.log(
      post
        ? `Posted Fence #${dayNum}: ${post.id}`
        : `Fence #${dayNum} was already posted`
    );
  } catch (error) {
    console.error(`Daily post for Fence #${dayNum} failed:`, error);
  }
  return c.json<TaskResponse>({}, 200);
});
