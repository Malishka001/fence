import './index.css';

import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { drawBoard, ease, makePuffs } from './board';
import type { Puff } from './board';
import { WORDS, getToday, msToNextPuzzle } from '../shared/fence';

const START = 0.2; // share of letter height visible at the start
const STEP = 0.12; // each wrong guess lowers the fence this much
const MAXGUESS = 6;
const STATS_KEY = 'fence-stats-v2';

const today = getToday();

type Result = {
  won: boolean;
  /** Guess number the word was found on (1–6); 0 for a loss. */
  guesses: number;
  word: string;
  wrong: number;
  daily: boolean;
  num: number;
};

type Stats = {
  played: number;
  wins: number;
  streak: number;
  /** dist[i] = wins on guess i + 1 */
  dist: number[];
  lastDay: number | null;
  lastResult: Result | null;
};

type Game = {
  word: string;
  daily: boolean;
  wrong: number;
  misses: string[];
  done: boolean;
};

type Phase = 'title' | 'play' | 'res';

// ---------- storage (localStorage may be blocked in the webview) ----------

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;
const num = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : 0;

const parseResult = (v: unknown): Result | null => {
  if (!isRecord(v) || typeof v.word !== 'string' || typeof v.won !== 'boolean')
    return null;
  return {
    won: v.won,
    word: v.word,
    guesses: num(v.guesses),
    wrong: num(v.wrong),
    daily: v.daily !== false,
    num: num(v.num),
  };
};

const emptyDist = () => Array.from({ length: MAXGUESS }, () => 0);

const loadStats = (): Stats => {
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(STATS_KEY) ?? '{}');
  } catch {
    raw = {};
  }
  const o = isRecord(raw) ? raw : {};
  const dist = emptyDist();
  if (Array.isArray(o.dist))
    o.dist.forEach((n: unknown, i) => i < MAXGUESS && (dist[i] = num(n)));
  return {
    played: num(o.played),
    wins: num(o.wins),
    streak: num(o.streak),
    dist,
    lastDay: typeof o.lastDay === 'number' ? o.lastDay : null,
    lastResult: parseResult(o.lastResult),
  };
};

const saveStats = (st: Stats) => {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(st));
  } catch {
    // ignore: stats are best-effort
  }
};

// ---------- helpers ----------

const scoreLine = (r: Result) => '🟫'.repeat(r.wrong) + (r.won ? '🟩' : '');

const shareText = (r: Result) => {
  const tag = r.daily ? `Fence #${r.num}` : 'Fence (practice)';
  const score = r.won ? `${r.guesses}/${MAXGUESS}` : `X/${MAXGUESS}`;
  return `${tag} · ${score}\n${scoreLine(r)}`;
};

const nextFenceIn = () => {
  const ms = msToNextPuzzle();
  return `Next fence in ${Math.floor(ms / 36e5)}h ${Math.floor((ms % 36e5) / 6e4)}m`;
};

const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for webviews where the async clipboard API is blocked.
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
};

const HELP_KEY = 'fence-help-seen';

const helpSeen = () => {
  try {
    return localStorage.getItem(HELP_KEY) === '1';
  } catch {
    return false;
  }
};

const markHelpSeen = () => {
  try {
    localStorage.setItem(HELP_KEY, '1');
  } catch {
    // ignore
  }
};

const DROP_MS = 250;
const PUFF_MS = 500;

/** Where the fence sits: never past 0.8 until the game is over, then below the word. */
const fenceLevel = (wrong: number, done: boolean) =>
  done ? 1.3 : START + STEP * Math.min(wrong, MAXGUESS - 1);

// ---------- icons ----------

const Icon = ({ d }: { d: string }) => (
  <svg
    viewBox="0 0 24 24"
    width="24"
    height="24"
    aria-hidden="true"
    focusable="false"
  >
    <path
      d={d}
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const ICON = {
  stats: 'M5 20V12M12 20V5M19 20v-5',
  help: 'M9 9a3 3 0 1 1 4.5 2.6c-.9.5-1.5 1.2-1.5 2.4M12 18.5v.01',
  home: 'M4 11l8-7 8 7M6 10v9h12v-9',
  close: 'M6 6l12 12M18 6L6 18',
};

const IconButton = ({
  icon,
  label,
  onClick,
}: {
  icon: keyof typeof ICON;
  label: string;
  onClick: () => void;
}) => (
  <button
    type="button"
    className="btn icon"
    onClick={onClick}
    aria-label={label}
  >
    <Icon d={ICON[icon]} />
  </button>
);

const Plank = ({ state }: { state: 'empty' | 'miss' | 'win' }) => (
  <svg
    className={`plank ${state}`}
    viewBox="0 0 24 40"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M2 10 L12 2 L22 10 V38 H2 Z" />
    {state !== 'empty' && (
      <>
        <circle cx="12" cy="15" r="1.6" />
        <circle cx="12" cy="30" r="1.6" />
      </>
    )}
  </svg>
);

// ---------- board ----------

type Anim = {
  word: string;
  level: number;
  from: number;
  to: number;
  t0: number;
  puffs: Puff[];
};

const Board = ({
  word,
  level,
  mini = false,
  label,
}: {
  word: string;
  level: number;
  mini?: boolean;
  label: string;
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const anim = useRef<Anim>({
    word,
    level,
    from: level,
    to: level,
    t0: 0,
    puffs: [],
  });

  const paint = useCallback((now: number) => {
    const cv = ref.current;
    if (!cv) return false;
    const a = anim.current;
    const p = Math.min(1, (now - a.t0) / DROP_MS);
    a.level = a.from + (a.to - a.from) * ease(p);
    const pp = a.puffs.length ? Math.min(1, (now - a.t0) / PUFF_MS) : 1;
    drawBoard(cv, a.word, a.level, a.puffs, pp);
    return p < 1 || pp < 1;
  }, []);

  // One short drop when the level changes; jump straight there for a new word.
  useEffect(() => {
    const a = anim.current;
    const reduce = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    if (a.word !== word || reduce) {
      a.word = word;
      a.from = a.to = a.level = level;
      a.puffs = [];
    } else if (a.to !== level) {
      a.from = a.level;
      a.to = level;
      a.t0 = performance.now();
      a.puffs = level > a.from ? makePuffs() : [];
    }
    let raf = 0;
    const tick = (now: number) => {
      if (paint(now)) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [word, level, paint]);

  // Redraw on resize and once the marker font has loaded.
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const redraw = () => {
      paint(performance.now());
    };
    const ro = new ResizeObserver(redraw);
    ro.observe(cv);
    if (document.fonts) {
      document.fonts.load('400 40px "Permanent Marker"').then(redraw, redraw);
    }
    return () => ro.disconnect();
  }, [paint]);

  return (
    <div className={mini ? 'board mini' : 'board'}>
      <canvas ref={ref} role="img" aria-label={label} />
    </div>
  );
};

// ---------- stats ----------

const StatsBlock = ({ st, hi }: { st: Stats; hi?: number | undefined }) => {
  const pct = st.played ? Math.round((100 * st.wins) / st.played) : 0;
  const max = Math.max(1, ...st.dist);
  return (
    <div className="statsblock">
      <div className="stats">
        <div>
          <b>{st.played}</b>
          <span>Played</span>
        </div>
        <div>
          <b>{pct}</b>
          <span>Win %</span>
        </div>
        <div>
          <b>{st.streak}</b>
          <span>Streak</span>
        </div>
      </div>
      <h3>Guess distribution</h3>
      <div className="dist">
        {st.dist.map((n, i) => (
          <div key={i} className="drow">
            <span>{i + 1}</span>
            <div className="dbar">
              <i
                className={hi === i + 1 ? 'hi' : ''}
                style={{ width: `${Math.max(9, (100 * n) / max)}%` }}
              >
                {n}
              </i>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ---------- modal ----------

const Modal = ({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" onClick={onClose}>
      <div
        ref={ref}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </div>
        {children}
      </div>
    </div>
  );
};

const HowToPlay = ({ onClose }: { onClose: () => void }) => (
  <Modal title="How to play" onClose={onClose}>
    <ol className="steps">
      <li>
        <p>
          <span className="num">1</span>A word is sprayed on the wall. You can
          see the tops of its letters.
        </p>
        <Board
          word="HELLO"
          level={START}
          mini
          label="Letter tops peeking over the fence"
        />
      </li>
      <li>
        <p>
          <span className="num">2</span>Type your guess. You get 6. Wrong-length
          words are free.
        </p>
        <div className="mock">
          <span className="mock-input">HOTEL</span>
          <span className="btn primary mock-btn">GUESS</span>
        </div>
      </li>
      <li>
        <p>
          <span className="num">3</span>Every wrong guess drops the fence a
          notch.
        </p>
        <Board
          word="HELLO"
          level={START + STEP * 3}
          mini
          label="The fence lowered after three wrong guesses"
        />
      </li>
    </ol>
    <button type="button" className="btn primary wide" onClick={onClose}>
      GOT IT
    </button>
  </Modal>
);

// ---------- app ----------

const newGame = (word: string, daily: boolean): Game => ({
  word,
  daily,
  wrong: 0,
  misses: [],
  done: false,
});

type Toast = { id: number; text: string };

export const App = () => {
  const [phase, setPhase] = useState<Phase>('title');
  const [modal, setModal] = useState<'help' | 'stats' | null>(() =>
    helpSeen() ? null : 'help'
  );
  const [game, setGame] = useState<Game>(() => newGame(today.word, true));
  const [result, setResult] = useState<Result | null>(null);
  const [stats, setStats] = useState<Stats>(loadStats);
  const [guess, setGuess] = useState('');
  const [toast, setToast] = useState<Toast | null>(null);
  const [copied, setCopied] = useState(false);
  const [next, setNext] = useState(nextFenceIn);
  const inputRef = useRef<HTMLInputElement>(null);

  const playedToday =
    stats.lastDay === today.dayNum && stats.lastResult !== null;

  // No auto-focus on the input: on mobile it pops the keyboard over the fence.
  useEffect(() => {
    if (phase !== 'res') return;
    const t = window.setInterval(() => setNext(nextFenceIn()), 30000);
    return () => window.clearInterval(t);
  }, [phase]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 1800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const say = (text: string) => setToast({ id: Date.now(), text });

  const closeModal = useCallback(() => {
    setModal((m) => {
      if (m === 'help') markHelpSeen();
      return null;
    });
  }, []);

  const shake = () => {
    const el = inputRef.current;
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  };

  const showResult = (r: Result) => {
    setGame((g) => ({ ...g, word: r.word, done: true }));
    setResult(r);
    setCopied(false);
    setNext(nextFenceIn());
    setPhase('res');
  };

  const begin = (word: string, daily: boolean) => {
    setGame(newGame(word, daily));
    setGuess('');
    setToast(null);
    setPhase('play');
  };

  const onPlay = () => {
    if (playedToday && stats.lastResult) {
      const r = stats.lastResult;
      setGame({ ...newGame(r.word, true), wrong: r.wrong, done: true });
      showResult(r);
    } else begin(today.word, true);
  };

  const finish = (g: Game, won: boolean) => {
    const r: Result = {
      won,
      guesses: won ? g.wrong + 1 : 0,
      word: g.word,
      wrong: g.wrong,
      daily: g.daily,
      num: today.dayNum,
    };
    if (g.daily) {
      const st = loadStats();
      const yesterday = st.lastDay === today.dayNum - 1;
      const dist = [...st.dist];
      if (won) dist[r.guesses - 1] = (dist[r.guesses - 1] ?? 0) + 1;
      const updated: Stats = {
        played: st.played + 1,
        wins: st.wins + (won ? 1 : 0),
        streak: won ? (yesterday ? st.streak + 1 : 1) : 0,
        dist,
        lastDay: today.dayNum,
        lastResult: r,
      };
      saveStats(updated);
      setStats(updated);
    }
    showResult(r);
  };

  const onGuess = (e: FormEvent) => {
    e.preventDefault();
    if (game.done) return;
    const v = guess.trim().toUpperCase();
    const problem = !v
      ? 'Type a guess first'
      : !/^[A-Z]+$/.test(v)
        ? 'Letters only'
        : v.length !== game.word.length
          ? `It has ${game.word.length} letters. That one's free!`
          : null;
    if (problem) {
      say(problem);
      shake();
      return;
    }
    if (game.misses.includes(v)) {
      say('Already tried that');
      shake();
      return;
    }
    setGuess('');
    if (v === game.word) {
      finish(game, true);
      return;
    }
    const g: Game = {
      ...game,
      wrong: game.wrong + 1,
      misses: [...game.misses, v],
    };
    setGame(g);
    if (g.wrong >= MAXGUESS) finish(g, false);
    else {
      const n = MAXGUESS - g.wrong;
      say(n === 1 ? 'Not it! Last guess' : `Not it! ${n} guesses left`);
    }
  };

  const onCopy = async () => {
    if (!result) return;
    const ok = await copyText(shareText(result));
    setCopied(ok);
    say(ok ? 'Copied to clipboard' : 'Could not copy');
  };

  const onPractice = () => {
    let i = today.dailyIdx;
    while (i === today.dailyIdx && WORDS.length > 1)
      i = Math.floor(Math.random() * WORDS.length);
    begin(WORDS[i] ?? today.word, false);
  };

  const won = result?.won ?? false;

  return (
    <div className="app">
      {toast && (
        <div key={toast.id} className="toast" role="status">
          {toast.text}
        </div>
      )}

      {phase === 'title' ? (
        <main className="title">
          <div className="topbar">
            <div className="meta">
              <b>#{today.dayNum}</b>
              <span>{today.label}</span>
            </div>
            <IconButton
              icon="stats"
              label="Statistics"
              onClick={() => setModal('stats')}
            />
          </div>
          <h1 className="logo">FENCE</h1>
          <Board
            word="GUESS"
            level={START}
            label="A word hidden behind a picket fence"
          />
          <button type="button" className="btn primary play" onClick={onPlay}>
            {playedToday ? 'SEE RESULT' : 'PLAY'}
          </button>
          <button
            type="button"
            className="btn wood"
            onClick={() => setModal('help')}
          >
            How to play
          </button>
        </main>
      ) : (
        <main className="game">
          <div className="topbar">
            <IconButton
              icon="home"
              label="Back to title"
              onClick={() => setPhase('title')}
            />
            <div className="meta center">
              <b>{game.daily ? `Fence #${today.dayNum}` : 'Practice'}</b>
            </div>
            <IconButton
              icon="help"
              label="How to play"
              onClick={() => setModal('help')}
            />
          </div>

          <Board
            word={game.word}
            level={fenceLevel(game.wrong, game.done)}
            label={
              game.done
                ? `The word was ${game.word}`
                : 'A word hidden behind a picket fence'
            }
          />

          {phase === 'play' && (
            <>
              <div
                className="slots"
                aria-label={`${game.wrong} of ${MAXGUESS} guesses used`}
                role="img"
              >
                {Array.from({ length: MAXGUESS }, (_, i) => (
                  <Plank key={i} state={i < game.wrong ? 'miss' : 'empty'} />
                ))}
              </div>
              <form className="guess" onSubmit={onGuess}>
                <input
                  ref={inputRef}
                  value={guess}
                  onChange={(e) => setGuess(e.target.value)}
                  placeholder="YOUR GUESS"
                  autoComplete="off"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  aria-label="Your guess"
                />
                <button className="btn primary">GUESS</button>
              </form>
              {game.misses.length > 0 && (
                <ul className="misses" aria-label="Wrong guesses">
                  {game.misses.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              )}
            </>
          )}

          {phase === 'res' && result && (
            <section className="panel res">
              <div className={won ? 'score' : 'score lose'}>
                {won ? `${result.guesses}/${MAXGUESS}` : 'Fenced out'}
              </div>
              <p className="reveal">
                <span>{won ? 'You found' : 'The word was'}</span>
                <b>{result.word}</b>
              </p>
              <div className="squares" aria-hidden="true">
                {Array.from({ length: result.wrong }, (_, i) => (
                  <i key={i} className="sq miss" />
                ))}
                {won && <i className="sq win" />}
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => void onCopy()}
                >
                  {copied ? 'COPIED' : 'COPY'}
                </button>
                <button type="button" className="btn wood" onClick={onPractice}>
                  Practice
                </button>
              </div>
              <StatsBlock
                st={stats}
                hi={result.daily && won ? result.guesses : undefined}
              />
              <p className="next">{next}</p>
            </section>
          )}
        </main>
      )}

      {modal === 'help' && <HowToPlay onClose={closeModal} />}
      {modal === 'stats' && (
        <Modal title="Statistics" onClose={closeModal}>
          <StatsBlock st={stats} />
          <p className="next">{nextFenceIn()}</p>
        </Modal>
      )}
    </div>
  );
};

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
