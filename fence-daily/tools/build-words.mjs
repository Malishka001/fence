// Builds the three answer lists in src/shared/words.ts. Run: node tools/build-words.mjs
// then node tools/build-dict.mjs.
//
// Difficulty comes from look-alike tops. Every letter has a "top shape" class (how
// its top looks in Archivo Black, the board font). A word's signature is its
// sequence of classes: COCOA = ROUND ROUND ROUND ROUND POINT. Its AMBIGUITY is how
// many words of the same length in the guess dictionary share that exact signature
// (the word itself included). Higher = harder to read from the tops alone.
//
//   Easy   5 letters, middle ambiguity (EASY band below)
//   Medium 6 letters, high ambiguity
//   Hard   7 letters, the most ambiguous
//
// Answers with ambiguity 1 are never used: their tops give them away.
//
// Word rules: SCOWL (wordlist-english) sizes 10–35 only (common words), English +
// American spellings, lowercase entries only (no proper nouns), must be in the
// guess dictionary, no words ending in S (no S plurals), no -ED / -ING / -EST
// forms, no comparatives (X+ER where X+EST is also a word: SADDER, HAPPIER), and
// nothing on BLOCK (offensive, grim, slang, archaic or odd words).
//
// Each list is then shuffled with a fixed seed: the order IS the play order
// (day n plays word n). Re-running gives the same result. Changing the rules or
// BLOCK reorders everything, so after launch only append words by hand.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import wordListPath from 'word-list';

const require = createRequire(import.meta.url);
const root = new URL('..', import.meta.url);

/** Top shape of every letter in the board font. */
const CLASSES = {
  ROUND: 'OCGQS',
  BOWL: 'PRBD',
  BAR: 'EFTZ',
  STEM: 'IJL',
  POINT: 'A',
  POSTS: 'HKMNU',
  DIAG: 'VWXY',
};
const classOf = new Map();
for (const [name, letters] of Object.entries(CLASSES)) {
  for (const l of letters) classOf.set(l, name);
}
for (const l of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
  if (!classOf.has(l)) throw new Error(`Letter ${l} has no top class`);
}
const signature = (w) => [...w].map((l) => classOf.get(l)).join(' ');

const BLOCK = new Set(
  [
    // carried over from the old lists
    'nicer safer cuter freer huger muter nuder edger dunno burro butte obese',
    'moron unset debug pence bosom cheep datum odder purer ruder sorer surer',
    'truer semen sperm queer thong grope peter tepee tonne sunup retch noose',
    'trump smote fount tumor bugger condom corpse bedder bettor bootee curter',
    'defter dourer funner perter rummer sourer tenser terser cruder denser',
    'dumber fonder hotter redder softer bigger closer faster harder higher',
    'longer nearer poorer deeper sooner mugger gunmen pusher rectum hooter',
    'ghetto mosque succor punter bomber stupid french petrol seduce murder',
    'deport renege bender rooter shorter cheaper greater farther funnier',
    'quieter younger crosser demurer fresher greener grosser gruffer obtuser',
    'oftener prouder queerer remoter rougher rounder securer serener sheerer',
    'smugger snugger soberer sounder sprucer steeper sterner stouter tougher',
    'untruer obscene torture rubbish dustbin trouser doormen dustmen foremen',
    'postmen gunshot shotgun coroner derange drunken thereof thereon therein',
    'demount courser snuffer forbore forgone consort connote',
    // added with the look-alike-tops ranking
    'booty nappy paddy mamma sizer skein clime fiche fiver pokey homey sally',
    'harry slake modal tarry franc undid polio hippy',
    'cancer canker cooper gibber hobbit lander linker mapper parser passer',
    'signer sucker titter better burble gusher',
    'carrion cripple flooder huskily piggish reelect sheller slitter slummer',
    'marcher',
  ]
    .join(' ')
    .split(/\s+/)
    .filter(Boolean)
);

/** Ambiguity bands per list: [min, max] inclusive. */
const LISTS = [
  { name: 'EASY_WORDS', label: 'Easy', len: 5, band: [5, 11], seed: 0x5a11 },
  { name: 'MEDIUM_WORDS', label: 'Medium', len: 6, band: [8, Infinity], seed: 0x6b22 },
  { name: 'HARD_WORDS', label: 'Hard', len: 7, band: [4, Infinity], seed: 0x7c33 },
];
const MIN_WORDS = 90;

/** The guess dictionary, as tools/build-dict.mjs builds it. */
const dict = readFileSync(wordListPath, 'utf8')
  .split(/\r?\n/)
  .filter((w) => /^[a-z]+$/.test(w))
  .map((w) => w.toUpperCase());
const inDict = new Set(dict);

/** Smallest SCOWL size each word appears in. */
const sizeOf = new Map();
for (const size of [35, 20, 10]) {
  for (const variant of ['english', 'american']) {
    for (const w of require(`wordlist-english/${variant}-words-${size}.json`)) {
      if (/^[a-z]+$/.test(w)) sizeOf.set(w, size);
    }
  }
}

const isComparative = (W) =>
  W.endsWith('ER') &&
  (inDict.has(`${W.slice(0, -2)}EST`) || inDict.has(`${W.slice(0, -1)}ST`));

const mulberry32 = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const out = LISTS.map(({ name, label, len, band, seed }) => {
  const shared = new Map();
  for (const w of dict) {
    if (w.length !== len) continue;
    const s = signature(w);
    shared.set(s, (shared.get(s) ?? 0) + 1);
  }
  const [lo, hi] = band;
  const ranked = [...sizeOf.keys()]
    .filter((w) => w.length === len && !BLOCK.has(w))
    .filter((w) => !w.endsWith('s') && !/(ed|ing|est)$/.test(w))
    .map((w) => w.toUpperCase())
    .filter((W) => inDict.has(W) && !isComparative(W))
    .map((W) => ({ w: W, a: shared.get(signature(W)) ?? 0 }))
    .filter((x) => x.a > 1 && x.a >= lo && x.a <= hi)
    // Re-ranked by ambiguity, hardest first; ties alphabetical.
    .sort((x, y) => y.a - x.a || (x.w < y.w ? -1 : 1));

  if (ranked.length < MIN_WORDS)
    throw new Error(`${label}: only ${ranked.length} words (need ${MIN_WORDS})`);
  console.log(
    `${label} (${len} letters, ambiguity ${lo}–${hi === Infinity ? 'max' : hi}): ${ranked.length} words`
  );
  console.log(
    `  top 10: ${ranked
      .slice(0, 10)
      .map((x) => `${x.w} ${x.a}`)
      .join(', ')}`
  );

  // Play order: a seeded shuffle, so difficulty doesn't drift from day to day.
  const words = ranked.map((x) => x.w).sort();
  const rand = mulberry32(seed);
  for (let i = words.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [words[i], words[j]] = [words[j], words[i]];
  }
  const rows = [];
  for (let i = 0; i < words.length; i += 10) {
    rows.push(
      '  ' +
        words
          .slice(i, i + 10)
          .map((w) => `'${w}'`)
          .join(', ') +
        ','
    );
  }
  return `export const ${name}: readonly string[] = [\n${rows.join('\n')}\n];`;
});

writeFileSync(
  new URL('src/shared/words.ts', root),
  `// Generated by tools/build-words.mjs. The order is the play order: day n plays
// word n of each list, so never reorder or remove words after launch; append only.
// Lists repeat once they run out (each has at least ${MIN_WORDS} words).

${out.join('\n\n')}
`
);
