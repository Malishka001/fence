import './index.css';

import {
  exitExpandedMode,
  getWebViewMode,
  requestExpandedMode,
} from '@devvit/web/client';
import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, MouseEvent, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { drawBoard, ease, makePuffs } from './board';
import type { Puff } from './board';
import {
  FENCES,
  MAX_GUESSES,
  MISS_SCORE,
  SLOTS,
  computeStats,
  dayTotal,
  getToday,
  isDayDone,
  isMiss,
  msToNextPuzzle,
  scoreLabel,
  shareText,
  specFor,
} from '../shared/fence';
import { loadDictionary } from '../shared/lookup';
import type { IsWord } from '../shared/lookup';
import type {
  DayScores,
  FenceSpec,
  History,
  Slot,
  Today,
} from '../shared/fence';
import type { Crowd } from '../shared/api';
import {
  BAR_LABELS,
  barIndex,
  betterThan,
  crowdAverage,
} from '../shared/crowd';
import {
  fetchCrowd,
  fetchMe,
  finishedDays,
  mergeHistory,
  postComment,
  sendResult,
} from './server';

const SAVE_KEY = 'fence-day-v1';
const HISTORY_KEY = 'fence-history-v1';
const HELP_KEY = 'fence-help-seen';
/** The last day this device sent its result to today's crowd. */
const CROWD_SENT_KEY = 'fence-crowd-sent-v1';

type Game = {
  word: string;
  wrong: number;
  misses: string[];
  done: boolean;
  won: boolean;
};

type Phase = 'title' | 'play' | 'done';

/** Where the player is today, so closing and reopening (or expanding) resumes. */
type Save = {
  day: number;
  phase: Phase;
  active: Slot;
  games: Partial<Record<Slot, Game>>;
};

// ---------- storage (localStorage may be blocked in the webview) ----------

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;
const num = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : 0;

const readJson = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};

const writeJson = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore: storage is best-effort
  }
};

const isSlot = (v: unknown): v is Slot =>
  v === 'dawn' || v === 'noon' || v === 'dusk';
const isPhase = (v: unknown): v is Phase =>
  v === 'title' || v === 'play' || v === 'done';

const parseGame = (v: unknown): Game | null => {
  if (!isRecord(v) || typeof v.word !== 'string' || !Array.isArray(v.misses))
    return null;
  return {
    word: v.word,
    wrong: num(v.wrong),
    misses: v.misses.filter((m): m is string => typeof m === 'string'),
    done: v.done === true,
    won: v.won === true,
  };
};

const emptySave = (day: number): Save => ({
  day,
  phase: 'title',
  active: 'dawn',
  games: {},
});

const loadSave = (day: number): Save => {
  const v = readJson(SAVE_KEY);
  if (!isRecord(v) || v.day !== day) return emptySave(day);
  const games: Partial<Record<Slot, Game>> = {};
  if (isRecord(v.games)) {
    for (const s of SLOTS) {
      const g = parseGame(v.games[s]);
      if (g) games[s] = g;
    }
  }
  const active = isSlot(v.active) ? v.active : 'dawn';
  const phase = isPhase(v.phase) ? v.phase : 'title';
  return { day, phase, active, games };
};

const loadHistory = (): History => {
  const raw = readJson(HISTORY_KEY);
  const out: History = {};
  if (!isRecord(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const day = Number(k);
    if (!Number.isInteger(day) || !isRecord(v)) continue;
    const d: DayScores = {};
    for (const s of SLOTS) {
      const n = v[s];
      if (
        typeof n === 'number' &&
        Number.isInteger(n) &&
        n >= 1 &&
        n <= MISS_SCORE
      )
        d[s] = n;
    }
    out[day] = d;
  }
  return out;
};

const loadSentDay = (): number | null => {
  const v = readJson(CROWD_SENT_KEY);
  return typeof v === 'number' ? v : null;
};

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

// ---------- helpers ----------

const newGame = (word: string): Game => ({
  word,
  wrong: 0,
  misses: [],
  done: false,
  won: false,
});

/** Today's game for a fence. The day's results win over a stale save. */
const gameFor = (
  save: Save,
  slot: Slot,
  today: Today,
  scores: DayScores
): Game => {
  const word = today.words[slot];
  const saved = save.games[slot];
  const g = saved && saved.word === word ? saved : newGame(word);
  const score = scores[slot];
  if (score === undefined || g.done) return g;
  return {
    ...g,
    done: true,
    won: !isMiss(score),
    wrong: isMiss(score) ? MAX_GUESSES : score - 1,
  };
};

const nextFencesIn = () => {
  const ms = msToNextPuzzle();
  return `Next fences in ${Math.floor(ms / 36e5)}h ${Math.floor((ms % 36e5) / 6e4)}m`;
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

const isExpanded = () => {
  try {
    return getWebViewMode() === 'expanded';
  } catch {
    return false;
  }
};

const DROP_MS = 250;
const PUFF_MS = 500;
/** How long the solved Hard fence stays up before the day's result. */
const LAST_HOLD_MS = 1600;
/** Fence level once a game is over: below the word. */
const DOWN = 1.3;

/** Where the fence sits: never past the last step until the game is over. */
const fenceLevel = (spec: FenceSpec, wrong: number, done: boolean) =>
  done ? DOWN : spec.start + spec.step * Math.min(wrong, MAX_GUESSES - 1);

// ---------- icons ----------

const ICON = {
  help: 'M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 17v.01',
  home: 'M4 11l8-7 8 7M6 10v9h12v-9',
  close: 'M6 6l12 12M18 6L6 18',
  expand: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7',
  collapse: 'M20 10h-6V4M4 14h6v6M14 10l7-7M10 14l-7 7',
  enter: 'M5 12h13M13 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  stats: 'M5 20v-6M12 20V5M19 20v-10',
  comment: 'M5 5h14v10H10l-4 4v-4H5z',
  lock: 'M8 11V8a4 4 0 0 1 8 0v3M6.5 11h11v9h-11z',
  chevron: 'M9.5 6l6 6-6 6',
};

const Icon = ({
  name,
  size = 20,
}: {
  name: keyof typeof ICON;
  size?: number;
}) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    aria-hidden="true"
    focusable="false"
  >
    <path
      d={ICON[name]}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const IconButton = ({
  icon,
  label,
  onClick,
}: {
  icon: keyof typeof ICON;
  label: string;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
}) => (
  <button
    type="button"
    className="btn icon"
    onClick={onClick}
    aria-label={label}
  >
    <Icon name={icon} />
  </button>
);

const Plank = ({ state }: { state: 'empty' | 'miss' }) => (
  <svg
    className={`plank ${state}`}
    viewBox="0 0 24 40"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M2 10 L12 2 L22 10 V38 H2 Z" />
  </svg>
);

const Planks = ({
  wrong,
  small = false,
}: {
  wrong: number;
  small?: boolean;
}) => (
  <div
    className={small ? 'slots small' : 'slots'}
    aria-label={`${wrong} of ${MAX_GUESSES} guesses used`}
    role="img"
  >
    {Array.from({ length: MAX_GUESSES }, (_, i) => (
      <Plank key={i} state={i < wrong ? 'miss' : 'empty'} />
    ))}
  </div>
);

/** One square per guess: cedar for a miss, green for the solve. */
const Squares = ({ score }: { score: number }) => (
  <div className="squares" aria-hidden="true">
    {Array.from({ length: Math.min(score, MAX_GUESSES) }, (_, i) => (
      <i
        key={i}
        className={!isMiss(score) && i === score - 1 ? 'sq win' : 'sq miss'}
      />
    ))}
  </div>
);

// ---------- board ----------

type Anim = {
  word: string;
  scene: Slot;
  level: number;
  from: number;
  to: number;
  t0: number;
  puffs: Puff[];
};

const Board = ({
  word,
  level,
  scene,
  size = 'full',
  label,
}: {
  word: string;
  level: number;
  scene: Slot;
  size?: 'full' | 'mini' | 'thumb';
  /** Omit for a decorative board. */
  label?: string;
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const anim = useRef<Anim>({
    word,
    scene,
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
    drawBoard(cv, a.word, a.level, a.puffs, pp, a.scene);
    return p < 1 || pp < 1;
  }, []);

  // One short drop when the level changes; jump straight there for a new word.
  useEffect(() => {
    const a = anim.current;
    const reduce = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    if (a.word !== word || a.scene !== scene || reduce) {
      a.word = word;
      a.scene = scene;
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
  }, [word, scene, level, paint]);

  // Redraw on resize and once the letter font has loaded.
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const redraw = () => {
      paint(performance.now());
    };
    const ro = new ResizeObserver(redraw);
    ro.observe(cv);
    if (document.fonts) {
      document.fonts.load('400 40px "Archivo Black"').then(redraw, redraw);
    }
    return () => ro.disconnect();
  }, [paint]);

  return (
    <div className={size === 'full' ? 'board' : `board ${size}`}>
      {label ? (
        <canvas ref={ref} role="img" aria-label={label} />
      ) : (
        <canvas ref={ref} aria-hidden="true" />
      )}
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

const EASY = specFor('dawn');

const HowToPlay = ({ onClose }: { onClose: () => void }) => (
  <Modal title="How to play" onClose={onClose}>
    <ol className="steps">
      <li>
        <p>
          <span className="num">1</span>A word is hidden behind the fence. You
          can see the tops of its letters.
        </p>
        <Board
          word="HELLO"
          level={EASY.start}
          scene="dawn"
          size="mini"
          label="Letter tops showing over the fence"
        />
      </li>
      <li>
        <p>
          <span className="num">2</span>Guess the word. It has to be a real
          word.
        </p>
      </li>
      <li>
        <p>
          <span className="num">3</span>Every miss lowers the fence. You get six
          guesses.
        </p>
        <Board
          word="HELLO"
          level={EASY.start + EASY.step * 3}
          scene="dawn"
          size="mini"
          label="The fence lowered after three misses"
        />
      </li>
      <li>
        <p>
          <span className="num">4</span>Three fences a day: Easy, Medium and
          Hard.
        </p>
      </li>
    </ol>
    <button type="button" className="btn primary wide" onClick={onClose}>
      Got it
    </button>
  </Modal>
);

const StatsView = ({
  history,
  today,
  onClose,
}: {
  history: History;
  today: number;
  onClose: () => void;
}) => {
  const st = computeStats(history, today);
  const tiles: [string, string][] = [
    [String(st.daysPlayed), 'Days played'],
    [String(st.streak), 'Current streak'],
    [String(st.bestStreak), 'Best streak'],
    [
      st.average === null ? '–' : String(Math.round(st.average * 10) / 10),
      'Average score',
    ],
  ];
  return (
    <Modal title="Statistics" onClose={onClose}>
      <dl className="tiles">
        {tiles.map(([v, k]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <h3 className="sub">Win rate</h3>
      <ul className="rates">
        {FENCES.map((f) => {
          const r = st.perFence[f.slot];
          const pct = r.played ? Math.round((r.wins / r.played) * 100) : null;
          return (
            <li key={f.slot}>
              <span className="rate-name">{f.name}</span>
              <span className="bar" aria-hidden="true">
                <i style={{ width: `${pct ?? 0}%` }} />
              </span>
              <span className="rate-pct">{pct === null ? '–' : `${pct}%`}</span>
            </li>
          );
        })}
      </ul>
      <p className="fine">
        Score is guesses used across the day. A miss counts as 7.
      </p>
    </Modal>
  );
};

// ---------- today's crowd ----------

const fmt = (n: number) => n.toLocaleString('en-US');

/** "Better than 72% of players", or null when there's nothing to say yet. */
const standing = (
  crowd: Crowd | null,
  scores: DayScores,
  counted: boolean
): string | null => {
  if (!crowd || !isDayDone(scores)) return null;
  const pct = betterThan(crowd, dayTotal(scores), counted);
  if (pct !== null) return `Better than ${pct}% of players`;
  return counted ? "You're the first to finish today" : null;
};

const CrowdView = ({
  crowd,
  scores,
  counted,
  onClose,
}: {
  crowd: Crowd | null;
  scores: DayScores;
  counted: boolean;
  onClose: () => void;
}) => {
  const [tab, setTab] = useState<Slot>('dawn');
  const avg = crowd ? crowdAverage(crowd) : null;
  const better = standing(crowd, scores, counted);
  const counts = crowd ? crowd.dist[tab] : [];
  const max = Math.max(1, ...counts);
  const own = scores[tab];
  const mine = own === undefined ? -1 : barIndex(own);

  return (
    <Modal title="Today's crowd" onClose={onClose}>
      {!crowd ? (
        <p className="crowd-head">Loading…</p>
      ) : (
        <div className="crowd-head">
          <p>
            {fmt(crowd.players)} played today
            {avg !== null && ` · average ${avg.toFixed(1)} guesses`}
          </p>
          {better && <p className="crowd-better">{better}</p>}
        </div>
      )}
      <div className="tabs" role="tablist" aria-label="Fence">
        {FENCES.map((f) => (
          <button
            key={f.slot}
            type="button"
            role="tab"
            aria-selected={tab === f.slot}
            className={tab === f.slot ? 'tab on' : 'tab'}
            onClick={() => setTab(f.slot)}
          >
            {f.name}
          </button>
        ))}
      </div>
      <ol
        className="dist"
        role="tabpanel"
        aria-label={`${specFor(tab).name} guess distribution`}
      >
        {BAR_LABELS.map((label, i) => {
          const n = counts[i] ?? 0;
          return (
            <li key={label} className={i === mine ? 'mine' : undefined}>
              <span className="dist-label">{label}</span>
              <span className="dist-track">
                <span
                  className="dist-bar"
                  style={{ width: `${Math.max(n / max, 0) * 100}%` }}
                />
                <span className="dist-n">{fmt(n)}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="fine">
        {mine >= 0
          ? 'Your bar is highlighted. X is a missed fence.'
          : 'X is a missed fence.'}
      </p>
    </Modal>
  );
};

// ---------- fence cards ----------

type CardState = 'locked' | 'open' | 'done';

const FenceCard = ({
  spec,
  state,
  game,
  score,
  onOpen,
}: {
  spec: FenceSpec;
  state: CardState;
  game: Game;
  score: number | undefined;
  onOpen: () => void;
}) => {
  const title = `${spec.name} · ${spec.len} letters`;
  let status: ReactNode;
  if (state === 'locked')
    status = (
      <span className="status">
        <Icon name="lock" size={14} />
        Locked
      </span>
    );
  else if (score !== undefined)
    status = (
      <span className="status">
        {isMiss(score) ? 'Missed' : `Solved in ${score}`}
      </span>
    );
  else status = <Planks wrong={game.wrong} small />;

  return (
    <button
      type="button"
      className={`card ${state}`}
      onClick={onOpen}
      disabled={state === 'locked'}
    >
      <Board
        word={state === 'done' ? game.word : ''}
        level={state === 'done' ? DOWN : 0}
        scene={spec.slot}
        size="thumb"
      />
      <span className="card-text">
        <span className="card-title">{title}</span>
        {status}
      </span>
      {state !== 'locked' && (
        <span className="chev">
          <Icon name="chevron" size={18} />
        </span>
      )}
    </button>
  );
};

// ---------- app ----------

type Toast = { id: number; text: string };

export const App = () => {
  const [today, setToday] = useState<Today>(getToday);
  const [save, setSave] = useState<Save>(() => loadSave(getToday().dayNum));
  const [history, setHistory] = useState<History>(loadHistory);
  const [modal, setModal] = useState<'help' | 'stats' | 'crowd' | null>(null);
  /** Logged-in username; null when logged out or not known yet. */
  const [me, setMe] = useState<string | null>(null);
  const [crowd, setCrowd] = useState<Crowd | null>(null);
  const [sentDay, setSentDay] = useState<number | null>(loadSentDay);
  /** Today's "Share in comments" progress; a new day starts idle again. */
  const [commentFor, setCommentFor] = useState<{
    day: number;
    state: 'busy' | 'done';
  } | null>(null);
  const sending = useRef(false);
  const [guess, setGuess] = useState('');
  const [toast, setToast] = useState<Toast | null>(null);
  const [copied, setCopied] = useState(false);
  const [next, setNext] = useState(nextFencesIn);
  /** Briefly keep the solved Hard board on screen before the day's result. */
  const [lastHold, setLastHold] = useState(false);
  const [expanded] = useState(isExpanded);
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  /** Each toast gets a new key so the same text can show again. */
  const toastId = useRef(0);

  const scores: DayScores = history[today.dayNum] ?? {};
  const nextSlot = SLOTS.find((s) => scores[s] === undefined) ?? null;
  const dayDone = nextSlot === null;
  const { phase, active } = save;
  const game = gameFor(save, active, today, scores);
  const spec = specFor(active);

  // Save where we are, so reopening (or the expanded view) picks up the same game.
  useEffect(() => {
    writeJson(SAVE_KEY, save);
  }, [save]);

  // Who's playing. Logged in: their saved days fill in this device's history.
  useEffect(() => {
    let live = true;
    fetchMe()
      .then(({ username, history: saved }) => {
        if (!live) return;
        setMe(username);
        if (Object.keys(saved).length === 0) return;
        const merged = mergeHistory(loadHistory(), saved);
        writeJson(HISTORY_KEY, merged);
        setHistory(merged);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  // Coming back (from the expanded view, another tab, or the next day): catch up.
  useEffect(() => {
    const sync = () => {
      const t = getToday();
      setToday((old) => (old.dayNum === t.dayNum ? old : t));
      setSave(loadSave(t.dayNum));
      setHistory(loadHistory());
      setSentDay(loadSentDay());
      setNext(nextFencesIn());
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') sync();
    };
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Fetch the guess dictionary for this fence's length as soon as it starts.
  const wordLen = game.word.length;
  const playing = phase === 'play' && !game.done;
  useEffect(() => {
    if (playing) loadDictionary(wordLen).catch(() => undefined);
  }, [playing, wordLen]);

  // Countdown on the day's result; at midnight UTC, the new fences open.
  useEffect(() => {
    if (phase !== 'done' || !dayDone) return;
    const t = window.setInterval(() => {
      setNext(nextFencesIn());
      const now = getToday();
      if (now.dayNum !== today.dayNum) {
        setToday(now);
        setSave(emptySave(now.dayNum));
      }
    }, 30000);
    return () => window.clearInterval(t);
  }, [phase, dayDone, today.dayNum]);

  // Once the day is done, count it in today's crowd (once per device; the
  // server also de-duplicates logged-in players). Retries on the next sync.
  useEffect(() => {
    const day = today.dayNum;
    const done = history[day];
    if (!done || !isDayDone(done) || sentDay === day || sending.current) return;
    sending.current = true;
    sendResult(day, done, finishedDays(history))
      .then((c) => {
        writeJson(CROWD_SENT_KEY, day);
        setSentDay(day);
        if (c) setCrowd(c);
      })
      .catch(() => undefined)
      .finally(() => {
        sending.current = false;
      });
  }, [history, today.dayNum, sentDay]);

  useEffect(() => {
    if (!lastHold) return;
    const t = window.setTimeout(() => setLastHold(false), LAST_HOLD_MS);
    return () => window.clearTimeout(t);
  }, [lastHold]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 1800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const say = (text: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, text });
  };

  const closeModal = useCallback(() => {
    markHelpSeen();
    setModal(null);
  }, []);

  const shake = () => {
    const el = inputRef.current;
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  };

  const reject = (text: string) => {
    say(text);
    shake();
  };

  const go = (to: Phase, which: Slot) => {
    setGuess('');
    setToast(null);
    setLastHold(false);
    setCopied(false);
    setNext(nextFencesIn());
    setSave((s) => ({ ...s, phase: to, active: which }));
  };

  /** Open a daily fence: play it, or show its result if it's finished. */
  const openSlot = (slot: Slot) => {
    if (scores[slot] !== undefined) {
      go('done', dayDone ? 'dusk' : slot);
      return;
    }
    if (slot !== nextSlot) return; // locked: play in order
    if (!helpSeen()) setModal('help');
    go('play', slot);
  };

  const onPlay = () => openSlot(nextSlot ?? 'dusk');

  const setGame = (g: Game) =>
    setSave((s) => ({ ...s, games: { ...s.games, [s.active]: g } }));

  const finish = (g: Game, won: boolean) => {
    const ended: Game = { ...g, done: true, won };
    setGame(ended);
    // Re-read so a result written by the other view is never counted twice.
    const h = loadHistory();
    const day: DayScores = { ...(h[today.dayNum] ?? {}) };
    day[active] ??= won ? g.wrong + 1 : MISS_SCORE;
    const updated: History = { ...h, [today.dayNum]: day };
    writeJson(HISTORY_KEY, updated);
    setHistory(updated);
    if (active === 'dusk') setLastHold(true);
    setCopied(false);
    setNext(nextFencesIn());
    setSave((s) => ({ ...s, phase: 'done' }));
  };

  const submit = async () => {
    if (game.done) return;
    const v = guess.trim().toUpperCase();
    if (!v) return;
    // Rejected guesses are free: no guess used, the fence stays put.
    if (v.length !== game.word.length) {
      reject(`Needs ${game.word.length} letters`);
      return;
    }
    let isWord: IsWord;
    try {
      isWord = await loadDictionary(v.length);
    } catch {
      reject("Couldn't check that word. Try again.");
      return;
    }
    if (v !== game.word && !isWord(v)) {
      reject('Not in word list');
      return;
    }
    if (game.misses.includes(v)) {
      reject('Nope');
      return;
    }
    setGuess('');
    if (v === game.word) {
      say('Got it');
      finish(game, true);
      return;
    }
    const g: Game = {
      ...game,
      wrong: game.wrong + 1,
      misses: [...game.misses, v],
    };
    if (g.wrong >= MAX_GUESSES) finish(g, false);
    else {
      setGame(g);
      say('Nope');
    }
  };

  const onGuess = (e: FormEvent) => {
    e.preventDefault();
    if (busy.current) return;
    busy.current = true;
    void submit().finally(() => {
      busy.current = false;
    });
  };

  const onCopy = async () => {
    setCopied(await copyText(shareText(today.dayNum, scores)));
  };

  const comment = commentFor?.day === today.dayNum ? commentFor.state : 'idle';

  const onComment = async () => {
    if (comment !== 'idle') return;
    const day = today.dayNum;
    setCommentFor({ day, state: 'busy' });
    try {
      const r = await postComment(day);
      setCommentFor({ day, state: 'done' });
      say(r.status === 'already' ? 'Already shared today' : 'Shared');
    } catch (e) {
      setCommentFor(null);
      say(e instanceof Error ? e.message : "Couldn't post your comment");
    }
  };

  const sizeButton = expanded ? (
    <IconButton
      icon="collapse"
      label="Exit full screen"
      onClick={(e) => {
        try {
          exitExpandedMode(e.nativeEvent);
        } catch {
          // already inline
        }
      }}
    />
  ) : (
    <IconButton
      icon="expand"
      label="Full screen"
      onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
    />
  );

  const statsButton = (
    <IconButton
      icon="stats"
      label="Statistics"
      onClick={() => setModal('stats')}
    />
  );

  const dateLine = `#${today.dayNum} · ${today.label}`;
  const showDay = phase === 'done' && dayDone && !lastHold;
  const todaysCrowd = crowd?.dayNum === today.dayNum ? crowd : null;
  const counted = (todaysCrowd?.counted ?? false) || sentDay === today.dayNum;

  // Fresh crowd counts whenever the day's result or the crowd view is up.
  const wantCrowd = showDay || modal === 'crowd';
  useEffect(() => {
    if (!wantCrowd) return;
    let live = true;
    fetchCrowd(today.dayNum)
      .then((c) => {
        if (live && c) setCrowd(c);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [wantCrowd, today.dayNum, sentDay]);

  const topbar = (meta: string, help: boolean) => (
    <div className="topbar">
      <IconButton
        icon="home"
        label="Home"
        onClick={() => go('title', active)}
      />
      <p className="meta">{meta}</p>
      <div className="tools">
        {help ? (
          <IconButton
            icon="help"
            label="How to play"
            onClick={() => setModal('help')}
          />
        ) : (
          statsButton
        )}
        {sizeButton}
      </div>
    </div>
  );

  let screen: ReactNode;

  if (phase === 'title') {
    screen = (
      <main className="title">
        <div className="topbar">
          <span className="spacer" />
          {statsButton}
          {sizeButton}
        </div>
        <h1 className="logo">FENCE</h1>
        <p className="meta">{dateLine}</p>
        <div className="cards">
          {FENCES.map((f) => {
            const score = scores[f.slot];
            const state: CardState =
              score !== undefined
                ? 'done'
                : f.slot === nextSlot
                  ? 'open'
                  : 'locked';
            return (
              <FenceCard
                key={f.slot}
                spec={f}
                state={state}
                game={gameFor(save, f.slot, today, scores)}
                score={score}
                onOpen={() => openSlot(f.slot)}
              />
            );
          })}
        </div>
        <button type="button" className="btn primary play" onClick={onPlay}>
          {dayDone ? 'See results' : 'Play'}
        </button>
        <div className="links">
          <button
            type="button"
            className="link"
            onClick={() => setModal('help')}
          >
            How to play
          </button>
          {dayDone && (
            <button
              type="button"
              className="link"
              onClick={() => setModal('crowd')}
            >
              Today's crowd
            </button>
          )}
        </div>
      </main>
    );
  } else if (showDay) {
    // ---- the day's result ----
    screen = (
      <main className="game">
        {topbar(dateLine, false)}
        <section className="day">
          <h2 className="day-total">Today: {dayTotal(scores)} guesses</h2>
          <p className="crowd-sum">
            {standing(todaysCrowd, scores, counted) ?? '\u00a0'}
          </p>
          <ul className="day-rows">
            {FENCES.map((f) => {
              const score = scores[f.slot] ?? MISS_SCORE;
              const word = today.words[f.slot];
              return (
                <li key={f.slot}>
                  <Board word={word} level={DOWN} scene={f.slot} size="thumb" />
                  <span className="day-name">
                    <span>{f.name}</span>
                    <b>{word}</b>
                  </span>
                  <span
                    className={isMiss(score) ? 'day-score miss' : 'day-score'}
                  >
                    {scoreLabel(score)}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="row">
            <button
              type="button"
              className={copied ? 'btn primary done' : 'btn primary'}
              onClick={() => void onCopy()}
            >
              {copied && <Icon name="check" />}
              Copy result
            </button>
            {me !== null && (
              <button
                type="button"
                className={comment === 'done' ? 'btn done' : 'btn'}
                onClick={() => void onComment()}
                disabled={comment !== 'idle' || sentDay !== today.dayNum}
              >
                <Icon name={comment === 'done' ? 'check' : 'comment'} />
                {comment === 'busy'
                  ? 'Posting…'
                  : comment === 'done'
                    ? 'Shared'
                    : 'Share in comments'}
              </button>
            )}
          </div>
          <div className="links">
            <button
              type="button"
              className="link"
              onClick={() => setModal('crowd')}
            >
              Today's crowd
            </button>
          </div>
          <p className="next">{next}</p>
        </section>
      </main>
    );
  } else {
    // ---- a fence: playing, or just finished ----
    const score = scores[active];
    const meta = `${spec.name} · ${spec.len} letters`;
    const nextSpec = nextSlot ? specFor(nextSlot) : null;
    screen = (
      <main className="game">
        {topbar(meta, true)}
        <Board
          word={game.word}
          level={fenceLevel(spec, game.wrong, game.done)}
          scene={spec.slot}
          label={
            game.done
              ? `The word was ${game.word}`
              : 'A word hidden behind a picket fence'
          }
        />

        {!game.done && (
          <>
            <Planks wrong={game.wrong} />
            <form className="guess" onSubmit={onGuess}>
              <input
                ref={inputRef}
                value={guess}
                onChange={(e) =>
                  setGuess(e.target.value.replace(/[^a-z]/gi, ''))
                }
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                aria-label="Your guess"
              />
              <button className="btn primary icon" aria-label="Guess">
                <Icon name="enter" />
              </button>
            </form>
            {game.misses.length > 0 && (
              <ul className="misses" aria-label="Misses">
                {game.misses.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
          </>
        )}

        {game.done && score !== undefined && (
          <section className="res">
            <p className="verdict">
              {spec.name} · {scoreLabel(score)}
            </p>
            <Squares score={score} />
            {nextSpec && !lastHold && (
              <button
                type="button"
                className="btn primary wide"
                onClick={() => openSlot(nextSpec.slot)}
              >
                Next: {nextSpec.name}
              </button>
            )}
          </section>
        )}
      </main>
    );
  }

  return (
    <div className={expanded ? 'app expanded' : 'app'}>
      {toast && (
        <div key={toast.id} className="toast" role="status">
          {toast.text}
        </div>
      )}
      {screen}
      {modal === 'help' && <HowToPlay onClose={closeModal} />}
      {modal === 'stats' && (
        <StatsView
          history={history}
          today={today.dayNum}
          onClose={closeModal}
        />
      )}
      {modal === 'crowd' && (
        <CrowdView
          crowd={todaysCrowd}
          scores={scores}
          counted={counted}
          onClose={closeModal}
        />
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
