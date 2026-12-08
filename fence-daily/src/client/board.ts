// Canvas renderer for the board: a brick wall with the word painted on it and a
// cedar picket fence in front, lit for dawn, noon or dusk. The layout is the same
// in every scene; only colour, shadow and weather change. `level` is how far down the fence sits, as a
// share of the letter height: 0 = fence top level with the letter tops, 1 = level
// with the baseline. The fence top is measured at the middle of the picket points,
// so the V notches show a little more and the points a little less.

export type Puff = { x: number; vx: number; vy: number; r: number };

export const ease = (p: number) => 1 - (1 - p) ** 3;

/** Deterministic noise so bricks, planks and stars don't flicker between frames. */
const rnd = (i: number, s: number) => {
  const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export type Scene = 'dawn' | 'noon' | 'dusk';

type Light = {
  sky: [string, string, string];
  stars: number;
  /** Soft glow on the horizon behind the wall: [colour, strength]. */
  glow: [string, number] | null;
  /** Brick HSL ranges: base + random spread. */
  brick: { h: [number, number]; s: [number, number]; l: [number, number] };
  mortar: string;
  cap: string;
  capEdge: string;
  /** Wash over the wall, top to bottom. */
  wash: [string, string];
  shadow: { color: string; blur: number; x: number; y: number };
  cedar: string[];
  cedarEdge: [string, string];
  sheen: string;
  grass: [string, string, string];
  groundShade: string;
  /** Low mist over the foot of the fence. */
  mist: string | null;
  dust: string;
};

const LIGHT: Record<Scene, Light> = {
  dawn: {
    sky: ['#9fb4d4', '#d9bfd0', '#f2d3c4'],
    stars: 0,
    glow: ['255,226,206', 0.55],
    brick: { h: [6, 10], s: [16, 8], l: [38, 6] },
    mortar: '#4a3f45',
    cap: '#3d3439',
    capEdge: 'rgba(255,228,220,.45)',
    wash: ['rgba(236,196,206,.10)', 'rgba(70,78,110,.28)'],
    shadow: { color: 'rgba(52,44,72,.32)', blur: 10, x: 6, y: 0 },
    cedar: ['#8e6b55', '#94705a', '#9a765e', '#8a6752'],
    cedarEdge: ['#7a5b48', '#7e5f4b'],
    sheen: 'rgba(255,226,220,.10)',
    grass: ['#4b6449', '#5a7656', '#3d553c'],
    groundShade: 'rgba(60,64,96,.25)',
    mist: 'rgba(236,232,242,.34)',
    dust: '226,214,214',
  },
  noon: {
    sky: ['#3f87cf', '#78b2e4', '#bfdff4'],
    stars: 0,
    glow: null,
    brick: { h: [8, 8], s: [36, 10], l: [40, 7] },
    mortar: '#6d625a',
    cap: '#5a4f48',
    capEdge: 'rgba(255,250,240,.5)',
    wash: ['rgba(255,244,220,.06)', 'rgba(40,24,16,.10)'],
    shadow: { color: 'rgba(28,18,10,.5)', blur: 1, x: 3, y: 2 },
    cedar: ['#a8774d', '#b07f52', '#b98858', '#a2724a'],
    cedarEdge: ['#8f6442', '#946846'],
    sheen: 'rgba(255,244,222,.14)',
    grass: ['#4f7c39', '#62914a', '#41692f'],
    groundShade: 'rgba(30,40,10,.18)',
    mist: null,
    dust: '214,196,170',
  },
  dusk: {
    sky: ['#1c2233', '#4a4352', '#a9786a'],
    stars: 10,
    glow: null,
    brick: { h: [10, 8], s: [16, 8], l: [26, 6] },
    mortar: '#2f2524',
    cap: '#272020',
    capEdge: 'rgba(200,150,120,.3)',
    wash: ['rgba(169,120,106,.12)', 'rgba(14,16,28,.5)'],
    shadow: { color: 'rgba(8,8,16,.45)', blur: 8, x: 4, y: 0 },
    cedar: ['#7f5a3e', '#86603f', '#8c6644', '#7a563a'],
    cedarEdge: ['#6a4c34', '#6f5039'],
    sheen: 'rgba(255,230,200,.06)',
    grass: ['#34452c', '#43573a', '#2b3925'],
    groundShade: 'rgba(12,10,24,.35)',
    mist: null,
    dust: '190,176,160',
  },
};

const PAINT = '#ece6da';
const FONT = '"Archivo Black", "Arial Black", system-ui, sans-serif';

export const makePuffs = (): Puff[] =>
  Array.from({ length: 10 }, () => ({
    x: Math.random(),
    vx: (Math.random() - 0.5) * 26,
    vy: 4 + Math.random() * 10,
    r: 3 + Math.random() * 4,
  }));

export const drawBoard = (
  cv: HTMLCanvasElement,
  word: string,
  level: number,
  puffs: Puff[],
  puffP: number,
  scene: Scene = 'dusk'
) => {
  const L = LIGHT[scene];
  const rect = cv.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = window.devicePixelRatio || 1;
  const pxW = Math.round(rect.width * dpr);
  const pxH = Math.round(rect.height * dpr);
  if (cv.width !== pxW || cv.height !== pxH) {
    cv.width = pxW;
    cv.height = pxH;
  }
  const c = cv.getContext('2d');
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = rect.width;
  const H = rect.height;
  c.clearRect(0, 0, W, H);

  const wallTop = Math.round(H * 0.17);
  const ground = Math.round(H * 0.9);

  // ---- sky ----
  const sky = c.createLinearGradient(0, 0, 0, wallTop);
  sky.addColorStop(0, L.sky[0]);
  sky.addColorStop(0.6, L.sky[1]);
  sky.addColorStop(1, L.sky[2]);
  c.fillStyle = sky;
  c.fillRect(0, 0, W, wallTop);
  if (L.glow) {
    const [rgb, a] = L.glow;
    const glow = c.createRadialGradient(
      W * 0.7,
      wallTop,
      0,
      W * 0.7,
      wallTop,
      W * 0.6
    );
    glow.addColorStop(0, `rgba(${rgb},${a})`);
    glow.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = glow;
    c.fillRect(0, 0, W, wallTop);
  }
  c.fillStyle = '#e8e4dc';
  for (let i = 0; i < L.stars; i++) {
    c.globalAlpha = 0.15 + rnd(i, 3) * 0.35;
    c.beginPath();
    c.arc(
      rnd(i, 1) * W,
      rnd(i, 2) * wallTop * 0.55,
      0.5 + rnd(i, 4) * 0.8,
      0,
      Math.PI * 2
    );
    c.fill();
  }
  c.globalAlpha = 1;

  // ---- brick wall ----
  const bh = Math.max(7, Math.min(15, H / 17));
  const bw = bh * 2.6;
  c.fillStyle = L.mortar;
  c.fillRect(0, wallTop, W, ground - wallTop);
  for (let row = 0, y = wallTop + 3; y < ground; row++, y += bh) {
    const off = row % 2 ? -bw / 2 : 0;
    for (let col = 0, x = off; x < W; col++, x += bw) {
      const k = row * 31 + col;
      const b = L.brick;
      c.fillStyle = `hsl(${b.h[0] + rnd(k, 5) * b.h[1]}, ${b.s[0] + rnd(k, 6) * b.s[1]}%, ${b.l[0] + rnd(k, 7) * b.l[1]}%)`;
      c.fillRect(x + 1, y + 1, bw - 2, bh - 2);
    }
  }
  c.fillStyle = L.cap;
  c.fillRect(0, wallTop - 2, W, 6);
  c.fillStyle = L.capEdge;
  c.fillRect(0, wallTop - 2, W, 1);
  const wash = c.createLinearGradient(0, wallTop, 0, ground);
  wash.addColorStop(0, L.wash[0]);
  wash.addColorStop(1, L.wash[1]);
  c.fillStyle = wash;
  c.fillRect(0, wallTop, W, ground - wallTop);

  // ---- painted word: solid, straight, evenly spaced ----
  const letters = [...word];
  const n = Math.max(1, letters.length);
  let size = Math.min(H * 0.32, (W * 0.84) / (n * 0.8));
  const gapK = 0.1; // space between letters, as a share of the font size
  const measure = () => {
    c.font = `400 ${size}px ${FONT}`;
    const ws = letters.map((ch) => c.measureText(ch).width);
    return { ws, tot: ws.reduce((x, y) => x + y, 0) + size * gapK * (n - 1) };
  };
  let m = measure();
  if (m.tot > W * 0.86) {
    size *= (W * 0.86) / m.tot;
    m = measure();
  }
  const asc = Math.max(
    1,
    ...letters.map((ch) => c.measureText(ch).actualBoundingBoxAscent)
  );
  const base = wallTop + (ground - wallTop) * 0.42 + asc / 2;
  const top = base - asc;
  const textH = base - top;
  c.textBaseline = 'alphabetic';
  c.fillStyle = PAINT;
  let x = (W - m.tot) / 2;
  letters.forEach((ch, k) => {
    c.fillText(ch, x, base);
    x += (m.ws[k] ?? 0) + size * gapK;
  });
  // A faint paint texture: tiny dark specks over the word box. They're close to
  // the brick colour, so they only show up on the paint.
  c.save();
  c.beginPath();
  c.rect((W - m.tot) / 2, top, m.tot, textH);
  c.clip();
  c.fillStyle = 'rgba(60,48,44,.12)';
  for (let i = 0; i < 260; i++) {
    c.fillRect(
      (W - m.tot) / 2 + rnd(i, 15) * m.tot,
      top + rnd(i, 16) * textH,
      0.6 + rnd(i, 17),
      0.6 + rnd(i, 18)
    );
  }
  c.restore();

  // ---- picket fence ----
  const fy = top + textH * level;
  const pw = Math.max(14, Math.min(40, W / 11));
  const th = Math.min(pw * 0.32, textH * 0.09);
  const count = Math.ceil(W / pw) + 2;
  const x0 = -pw * 0.35;
  // Uneven heights, but never more than half a point either way.
  const shoulders = Array.from(
    { length: count },
    (_, i) => fy + th / 2 + (rnd(i, 10) - 0.5) * Math.min(4, th * 0.3)
  );
  const picket = (i: number) => {
    const px = x0 + i * pw;
    const s = shoulders[i] ?? fy;
    c.beginPath();
    c.moveTo(px + 0.5, s);
    c.lineTo(px + pw / 2, s - th);
    c.lineTo(px + pw - 0.5, s);
    c.lineTo(px + pw - 0.5, H);
    c.lineTo(px + 0.5, H);
    c.closePath();
  };

  // shadow cast on the wall: long and soft at dawn and dusk, short and hard at noon
  c.save();
  c.shadowColor = L.shadow.color;
  c.shadowBlur = L.shadow.blur;
  c.shadowOffsetX = L.shadow.x;
  c.shadowOffsetY = L.shadow.y;
  c.fillStyle = L.cedarEdge[0];
  for (let i = 0; i < count; i++) {
    picket(i);
    c.fill();
  }
  c.restore();

  const nailR = Math.max(1.2, pw * 0.05);
  for (let i = 0; i < count; i++) {
    const px = x0 + i * pw;
    const s = shoulders[i] ?? fy;
    const g = c.createLinearGradient(px, 0, px + pw, 0);
    g.addColorStop(0, L.cedarEdge[0]);
    g.addColorStop(
      0.45,
      L.cedar[Math.floor(rnd(i, 11) * L.cedar.length)] ?? L.cedarEdge[1]
    );
    g.addColorStop(1, L.cedarEdge[1]);
    picket(i);
    c.fillStyle = g;
    c.fill();

    c.save();
    c.clip();
    c.strokeStyle = 'rgba(50,34,22,.28)';
    c.lineWidth = 1;
    for (let gi = 0; gi < 3; gi++) {
      const gx =
        px + pw * (0.22 + gi * 0.28) + (rnd(i * 3 + gi, 12) - 0.5) * pw * 0.12;
      c.beginPath();
      c.moveTo(gx, s - th);
      for (let yy = s - th; yy < H; yy += 14) {
        c.lineTo(gx + Math.sin((yy + i * 40) * 0.05 + gi) * 1.4, yy);
      }
      c.stroke();
    }
    c.fillStyle = L.sheen;
    c.fillRect(px, s - th, pw * 0.35, H);
    c.restore();

    picket(i);
    c.lineWidth = 1;
    c.strokeStyle = 'rgba(30,20,14,.55)';
    c.stroke();

    for (const ny of [s + Math.max(8, H * 0.1), s + H * 0.5]) {
      if (ny > ground) continue;
      c.fillStyle = '#2a2420';
      c.beginPath();
      c.arc(px + pw / 2, ny, nailR, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = 'rgba(255,240,220,.25)';
      c.beginPath();
      c.arc(
        px + pw / 2 - nailR * 0.35,
        ny - nailR * 0.35,
        nailR * 0.4,
        0,
        Math.PI * 2
      );
      c.fill();
    }
  }

  // dust kicked up when the fence drops
  if (puffs.length && puffP < 1) {
    const e = ease(puffP);
    c.fillStyle = `rgba(${L.dust},${0.4 * (1 - puffP)})`;
    for (const p of puffs) {
      c.beginPath();
      c.arc(
        p.x * W + p.vx * e,
        fy - th * 0.3 - p.vy * e,
        p.r * (1 + e * 1.4),
        0,
        Math.PI * 2
      );
      c.fill();
    }
  }

  // ---- grass ----
  const gshade = c.createLinearGradient(0, ground - H * 0.15, 0, ground);
  gshade.addColorStop(0, 'rgba(0,0,0,0)');
  gshade.addColorStop(1, L.groundShade);
  c.fillStyle = gshade;
  c.fillRect(0, ground - H * 0.15, W, H * 0.15);
  c.fillStyle = L.grass[0];
  c.fillRect(0, ground, W, H - ground);
  for (let gx = 0, i = 0; gx < W; gx += 3, i++) {
    const bl = 3 + rnd(i, 13) * 7;
    c.fillStyle = rnd(i, 14) > 0.5 ? L.grass[1] : L.grass[2];
    c.beginPath();
    c.moveTo(gx, ground + 2);
    c.lineTo(gx + 1.5, ground - bl);
    c.lineTo(gx + 3, ground + 2);
    c.fill();
  }

  // ---- low mist (dawn) ----
  if (L.mist) {
    const top = ground - H * 0.22;
    const mist = c.createLinearGradient(0, top, 0, H);
    mist.addColorStop(0, 'rgba(236,232,242,0)');
    mist.addColorStop(0.6, L.mist);
    mist.addColorStop(1, 'rgba(236,232,242,.12)');
    c.fillStyle = mist;
    c.fillRect(0, top, W, H - top);
  }
};
