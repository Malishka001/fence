// Guess dictionary, one chunk per word length, loaded only when a fence of that
// length starts (so the splash and title screen never pay for it).

export type IsWord = (word: string) => boolean;

/** Binary search over a sorted run of fixed-length words. `word` must be uppercase A–Z. */
const searchRun = (run: string, len: number, word: string): boolean => {
  if (word.length !== len) return false;
  let lo = 0;
  let hi = run.length / len - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const w = run.slice(mid * len, mid * len + len);
    if (w === word) return true;
    if (w < word) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
};

// Literal paths, so the bundler splits each length into its own chunk.
const importRun = (len: number): Promise<string> => {
  switch (len) {
    case 5:
      return import('./dict/dict5').then((m) => m.RUN);
    case 6:
      return import('./dict/dict6').then((m) => m.RUN);
    case 7:
      return import('./dict/dict7').then((m) => m.RUN);
    default:
      return Promise.resolve('');
  }
};

const loads = new Map<number, Promise<IsWord>>();

/** The checker for words of `len` letters. A failed load is retried on the next call. */
export const loadDictionary = (len: number): Promise<IsWord> => {
  let p = loads.get(len);
  if (!p) {
    p = importRun(len).then(
      (run): IsWord =>
        (w) =>
          searchRun(run, len, w)
    );
    p.catch(() => loads.delete(len));
    loads.set(len, p);
  }
  return p;
};
