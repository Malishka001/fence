// Canvas renderer for the board: a brick wall at dusk with the word sprayed on it,
// and a cedar picket fence in front. `level` is how far down the fence sits, as a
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

const CEDAR = ['#9a5f36', '#a0643a', '#a86b40', '#93592f'];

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
  puffP: number
) => {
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
  sky.addColorStop(0, '#1f2a44');
  sky.addColorStop(0.6, '#7a4e63');
  sky.addColorStop(1, '#f08a4b');
  c.fillStyle = sky;
  c.fillRect(0, 0, W, wallTop);
  c.fillStyle = '#fbefd9';
  for (let i = 0; i < 16; i++) {
    c.globalAlpha = 0.25 + rnd(i, 3) * 0.55;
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
  c.fillStyle = '#3f2622';
  c.fillRect(0, wallTop, W, ground - wallTop);
  for (let row = 0, y = wallTop + 3; y < ground; row++, y += bh) {
    const off = row % 2 ? -bw / 2 : 0;
    for (let col = 0, x = off; x < W; col++, x += bw) {
      const k = row * 31 + col;
      c.fillStyle = `hsl(${8 + rnd(k, 5) * 10}, ${30 + rnd(k, 6) * 12}%, ${27 + rnd(k, 7) * 9}%)`;
      c.fillRect(x + 1, y + 1, bw - 2, bh - 2);
    }
  }
  c.fillStyle = '#2e1b18';
  c.fillRect(0, wallTop - 2, W, 6);
  c.fillStyle = 'rgba(240,138,75,.55)';
  c.fillRect(0, wallTop - 2, W, 1.5);
  const dusk = c.createLinearGradient(0, wallTop, 0, ground);
  dusk.addColorStop(0, 'rgba(240,138,75,.22)');
  dusk.addColorStop(1, 'rgba(16,18,40,.5)');
  c.fillStyle = dusk;
  c.fillRect(0, wallTop, W, ground - wallTop);

  // ---- graffiti word ----
  const letters = [...word];
  const n = Math.max(1, letters.length);
  let size = Math.min(H * 0.34, (W * 0.84) / (n * 0.7));
  const setFont = () => {
    c.font = `400 ${size}px "Permanent Marker", "Marker Felt", cursive`;
  };
  const measure = () => {
    setFont();
    const ws = letters.map((ch) => c.measureText(ch).width);
    return { ws, tot: ws.reduce((a, b) => a + b, 0) + size * 0.06 * (n - 1) };
  };
  let m = measure();
  if (m.tot > W * 0.88) {
    size *= (W * 0.88) / m.tot;
    m = measure();
  }
  const asc = Math.max(
    1,
    ...letters.map((ch) => c.measureText(ch).actualBoundingBoxAscent)
  );
  const ol = size * 0.05; // outline thickness outside the glyph
  const base = wallTop + (ground - wallTop) * 0.42 + asc / 2;
  const top = base - asc; // the painted letter, not its outline
  const textH = base - top;
  let x = (W - m.tot) / 2;
  c.lineJoin = 'round';
  c.textBaseline = 'alphabetic';
  letters.forEach((ch, k) => {
    const w = m.ws[k] ?? 0;
    c.save();
    c.translate(x + w / 2, base + (rnd(k, 8) - 0.5) * size * 0.04);
    c.rotate((rnd(k, 9) - 0.5) * 0.07);
    c.lineWidth = ol * 2;
    c.strokeStyle = '#1a1630';
    c.strokeText(ch, -w / 2, 0);
    c.shadowColor = 'rgba(255,176,120,.45)';
    c.shadowBlur = size * 0.12;
    c.fillStyle = '#fbe9c9';
    c.fillText(ch, -w / 2, 0);
    c.restore();
    x += w + size * 0.06;
  });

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

  // soft shadow cast on the wall
  c.save();
  c.shadowColor = 'rgba(8,6,18,.55)';
  c.shadowBlur = 6;
  c.shadowOffsetX = 4;
  c.shadowOffsetY = 0;
  c.fillStyle = '#6b3d1f';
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
    g.addColorStop(0, '#7a4626');
    g.addColorStop(
      0.45,
      CEDAR[Math.floor(rnd(i, 11) * CEDAR.length)] ?? '#a0643a'
    );
    g.addColorStop(1, '#83502c');
    picket(i);
    c.fillStyle = g;
    c.fill();

    c.save();
    c.clip();
    c.strokeStyle = 'rgba(70,36,16,.35)';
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
    c.fillStyle = 'rgba(255,210,160,.1)';
    c.fillRect(px, s - th, pw * 0.35, H);
    c.restore();

    picket(i);
    c.lineWidth = 1.5;
    c.strokeStyle = '#3d220f';
    c.stroke();

    for (const ny of [s + Math.max(8, H * 0.1), s + H * 0.5]) {
      if (ny > ground) continue;
      c.fillStyle = '#2a1a12';
      c.beginPath();
      c.arc(px + pw / 2, ny, nailR, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = 'rgba(255,220,180,.45)';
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
    c.fillStyle = `rgba(214,186,150,${0.55 * (1 - puffP)})`;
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
  gshade.addColorStop(0, 'rgba(12,10,24,0)');
  gshade.addColorStop(1, 'rgba(12,10,24,.35)');
  c.fillStyle = gshade;
  c.fillRect(0, ground - H * 0.15, W, H * 0.15);
  c.fillStyle = '#3b5d2a';
  c.fillRect(0, ground, W, H - ground);
  for (let gx = 0, i = 0; gx < W; gx += 3, i++) {
    const bl = 3 + rnd(i, 13) * 7;
    c.fillStyle = rnd(i, 14) > 0.5 ? '#4f7a37' : '#2f4a21';
    c.beginPath();
    c.moveTo(gx, ground + 2);
    c.lineTo(gx + 1.5, ground - bl);
    c.lineTo(gx + 3, ground + 2);
    c.fill();
  }
};
