import { context, reddit, redis } from '@devvit/web/server';
import { getToday } from '../../shared/fence';

export const postTitle = (dayNum: number) =>
  `Fence #${dayNum} – what's behind the fence?`;

/** Create today's post. Used by the mod menu and on install. */
export const createPost = async (dayNum: number = getToday().dayNum) =>
  await reddit.submitCustomPost({
    subredditName: context.subredditName,
    title: postTitle(dayNum),
    textFallback: {
      text: `Fence #${dayNum}: guess the word hidden behind the fence. Play on the Reddit app or new Reddit.`,
    },
  });

/**
 * The daily post from the scheduler. Claims the day in Redis first so a
 * retried or duplicate run never posts the same day twice.
 */
export const createDailyPost = async (dayNum: number) => {
  const key = `daily-post:${dayNum}`;
  const claimed = await redis.set(key, 'pending', {
    nx: true,
    expiration: new Date(Date.now() + 3 * 864e5),
  });
  if (!claimed) return null;
  try {
    const post = await createPost(dayNum);
    await redis.set(key, post.id, {
      expiration: new Date(Date.now() + 3 * 864e5),
    });
    return post;
  } catch (error) {
    await redis.del(key);
    throw error;
  }
};
