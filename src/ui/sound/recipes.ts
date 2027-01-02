import type { Blade, Element, Gun, Surface } from './cues';
import type { Kit } from './kit';
import { clipOf } from './clip';

/** Every sound in the game. They are worked out on the spot, all but `scream`, which is a recording. */
export type Sound =
  | `die.${Surface | 'felt' | 'die'}` | `step.${Surface}` | `thonk.${Surface}` | `topple.${Surface}` | 'slup'
  | `swing.${Blade}` | `gun.${Gun}` | 'slice' | 'shatter' | 'parry' | 'ricochet' | 'ignore'
  | `spell.${Element}.${0 | 1}` | `bless.${0 | 1}` | `curse.${0 | 1}` | 'fizzle' | 'mend' | `cast.${'harm' | 'gift'}` | `muse.${'harm' | 'gift'}`
  | 'ward' | 'surge' | 'wild' | 'resolve' | 'falter' | 'grim' | 'counter' | 'dash' | 'emerge'
  | `whoosh.${'melee' | 'ranged' | 'won' | 'lost' | 'start'}` | `wreck.${'cut' | 'break'}` | 'scream' | 'select'
  | 'jump' | `climb.${'wood' | 'metal'}`
  | 'boom' | 'click' | 'crash' | 'hum' | `cry.${'move' | 'attack'}.${0 | 1}` | 'triumph' | 'loss' | 'turn' | 'ready' | 'note';

export interface Voice {
  /** For `hum` and `cry`: the pitch of the voice in hertz. */
  pitch?: number;
  /** For `triumph` and `loss`: a whole unit rather than a few of its models. */
  whole?: boolean;
}
type Recipe = (k: Kit, v: Voice) => void;

const METAL = [1, 1.47, 2.09, 2.56, 3.42], BELL = [1, 2, 2.4, 3, 4.5], GLASS = [1, 2.76, 5.4];

/** What the ground answers when something lands on it. `s` is how hard. */
const GROUND: Record<Surface, (k: Kit, s: number) => void> = {
  ground: (k, s) => {
    k.hiss({ type: 'lowpass', f: k.vary(520), to: 160, dur: 0.1, g: 0.55 * s });
    k.tone({ f: k.vary(125), to: 58, dur: 0.11, g: 0.5 * s });
    k.hiss({ f: k.vary(2600), dur: 0.05, at: 0.012, g: 0.07 * s });
  },
  wood: (k, s) => {
    const f = k.vary(205);
    k.tone({ f, to: f * 0.86, dur: 0.13, g: 0.5 * s });
    k.tone({ f: f * 2.4, dur: 0.07, g: 0.24 * s, type: 'triangle' });
    k.tone({ f: f * 4.1, dur: 0.035, g: 0.12 * s, type: 'triangle' });
    k.hiss({ f: 950, q: 1.6, dur: 0.03, g: 0.3 * s });
  },
  stone: (k, s) => {
    k.hiss({ f: k.vary(2100), q: 1.4, dur: 0.045, g: 0.5 * s });
    k.tone({ f: k.vary(980), to: 800, dur: 0.035, g: 0.22 * s, type: 'triangle' });
    k.tone({ f: k.vary(150), to: 85, dur: 0.07, g: 0.4 * s });
  },
  metal: (k, s) => {
    k.ring(k.vary(285, 0.05), [1, 1.52, 2.31, 3.17, 4.6], { dur: 0.42, g: 0.24 * s });
    k.tone({ f: 105, to: 70, dur: 0.14, g: 0.36 * s });
    k.hiss({ f: 3300, dur: 0.02, g: 0.3 * s });
  },
};

/** Where the mouth rings for each vowel, in hertz. */
const VOWEL = { ah: [760, 1250, 2700], oh: [470, 860, 2500] };
type Vowel = keyof typeof VOWEL;
/** `f` lists the pitches that the voice slides through. With `h` it starts on a breath. */
interface Syllable { at: number; dur: number; f: number[]; v: Vowel; h?: boolean; g?: number }
/** Somebody calling out with their mouth open. */
const say = (k: Kit, list: Syllable[]) => {
  const { ctx } = k;
  for (const { at, dur, f, v, h, g = 1 } of list) {
    const t = k.t0 + at + (h ? 0.05 : 0), end = t + dur, throat = ctx.createOscillator(), env = ctx.createGain();
    if (h) VOWEL[v].slice(0, 2).forEach((at1, i) => k.hiss({ f: at1, q: 2, at, a: 0.03, dur: 0.12, g: (i ? 0.1 : 0.16) * g }));
    throat.type = 'sawtooth';
    f.forEach((p, i) => (i ? throat.frequency.linearRampToValueAtTime(p, t + (dur * i) / (f.length - 1)) : throat.frequency.setValueAtTime(p, t)));
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(g, t + 0.025);
    env.gain.setValueAtTime(g, t + dur * 0.55);
    env.gain.linearRampToValueAtTime(0.0001, end);
    [0.5, 0.3, 0.1].forEach((loud, i) => {
      const mouth = ctx.createBiquadFilter(), mix = ctx.createGain();
      mouth.type = 'bandpass'; mouth.Q.value = [5, 8, 10][i]; mix.gain.value = loud;
      mouth.frequency.setValueAtTime(VOWEL[v][i], t);
      throat.connect(mouth).connect(mix).connect(env);
    });
    env.connect(k.out);
    throat.start(t); throat.stop(end + 0.05);
  }
};
/** Somebody cross with their mouth shut: a low voice that shakes `rough` times a second, and sinks as it runs out of breath. */
const growl = (k: Kit, f: number, dur: number, rough: number) => {
  const { ctx, t0 } = k, throat = ctx.createOscillator(), shake = ctx.createOscillator(), deep = ctx.createGain(), wobble = ctx.createGain(), rattle = ctx.createGain(), env = ctx.createGain();
  throat.type = 'sawtooth';
  throat.frequency.setValueAtTime(f, t0);
  throat.frequency.linearRampToValueAtTime(f * 1.12, t0 + dur * 0.3);
  throat.frequency.linearRampToValueAtTime(f * 0.78, t0 + dur);
  shake.type = 'triangle'; shake.frequency.value = rough;
  deep.gain.value = 0.45; wobble.gain.value = f * 0.05; rattle.gain.value = 0.55;
  shake.connect(deep).connect(rattle.gain);
  shake.connect(wobble).connect(throat.frequency);
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(1, t0 + 0.06);
  env.gain.setValueAtTime(1, t0 + dur * 0.6);
  env.gain.linearRampToValueAtTime(0.0001, t0 + dur);
  for (const [at, q, loud] of [[420, 1.2, 0.3], [950, 4, 0.12], [2100, 6, 0.03]]) {
    const nose = ctx.createBiquadFilter(), mix = ctx.createGain();
    nose.type = at < 500 ? 'lowpass' : 'bandpass';
    nose.frequency.value = at; nose.Q.value = q; mix.gain.value = loud;
    throat.connect(nose).connect(mix).connect(rattle);
  }
  rattle.connect(env).connect(k.out);
  for (const o of [throat, shake]) { o.start(t0); o.stop(t0 + dur + 0.05); }
};
/** A voice is pitched higher when it calls out than when it hums. */
const cry = (f: (p: number) => Syllable[]): Recipe => (k, v) => say(k, f(k.vary((v.pitch ?? 150) * 1.15, 0.04)));

const die = (body: (k: Kit) => void): Recipe => k => {
  // Hard resin: a very short, bright knock.
  k.hiss({ f: k.vary(3100, 0.15), q: 1.8, dur: 0.02, g: 0.4 });
  k.tone({ f: k.vary(1500, 0.12), to: 1050, dur: 0.028, g: 0.25, type: 'triangle' });
  body(k);
};
/** The plastic base of a miniature being set down. */
const thonk = (s: Surface): Recipe => k => {
  k.tone({ f: k.vary(250), to: 135, dur: 0.12, g: 0.42 });
  k.tone({ f: k.vary(560), to: 400, dur: 0.045, g: 0.18, type: 'triangle' });
  GROUND[s](k, 0.75);
};
const step = (s: Surface): Recipe => k => { GROUND[s](k, 0.34); k.hiss({ f: k.vary(s === 'metal' ? 1900 : 1200, 0.2), dur: 0.09, a: 0.03, g: 0.05 }); };
const topple = (s: Surface): Recipe => k => { GROUND[s](k, 0.8); k.tone({ f: 190, to: 90, dur: 0.1, at: 0.09, g: 0.3 }); GROUND[s === 'metal' ? 'ground' : s](k, 0.3); };

const gun: Record<Gun, Recipe> = {
  rifle: k => {
    k.hiss({ type: 'highpass', f: 2600, dur: 0.03, g: 0.45 });
    k.hiss({ f: k.vary(1700), to: 260, q: 0.7, dur: 0.2, g: 0.75 });
    k.tone({ f: k.vary(170), to: 45, dur: 0.15, g: 0.6 });
  },
  shotgun: k => {
    k.hiss({ type: 'lowpass', f: k.vary(3800), to: 200, dur: 0.36, g: 0.8 });
    k.tone({ f: 135, to: 34, dur: 0.26, g: 0.75 });
    // Pumped for the next one.
    k.hiss({ f: 2300, q: 3, dur: 0.05, at: 0.3, g: 0.2 });
    k.hiss({ f: 1600, q: 3, dur: 0.05, at: 0.39, g: 0.22 });
  },
  laser: k => {
    const f = k.vary(2100, 0.1);
    k.tone({ f, to: 170, dur: 0.24, g: 0.26, type: 'sawtooth', cut: 3600 });
    k.tone({ f: f * 1.5, to: 260, dur: 0.17, g: 0.14, type: 'square', cut: 3000 });
    k.hiss({ f: 5200, to: 1200, q: 2, dur: 0.14, g: 0.2 });
  },
  launcher: k => {
    k.tone({ f: 150, to: 48, dur: 0.24, g: 0.65 });
    k.hiss({ type: 'lowpass', f: 900, to: 250, dur: 0.26, g: 0.5 });
    k.hiss({ f: 900, to: 2600, q: 5, a: 0.1, dur: 0.36, at: 0.06, g: 0.16 });
    k.hiss({ type: 'lowpass', f: 1800, to: 90, dur: 0.6, at: 0.4, g: 0.75 });
    k.tone({ f: 95, to: 30, dur: 0.5, at: 0.4, g: 0.65 });
  },
  flame: k => {
    k.hiss({ type: 'lowpass', f: 500, to: 1900, a: 0.12, dur: 0.75, g: 0.5 });
    k.hiss({ f: 330, q: 1.5, a: 0.06, dur: 0.6, g: 0.45 });
    for (let i = 0; i < 6; i++) k.hiss({ f: k.vary(3600, 0.4), q: 4, dur: 0.02, at: 0.1 + Math.random() * 0.5, g: 0.22 });
  },
  spit: k => {
    k.tone({ f: k.vary(420), to: 130, dur: 0.12, g: 0.4 });
    k.hiss({ f: k.vary(900), to: 2600, q: 3.5, dur: 0.12, g: 0.4 });
    k.hiss({ f: 1500, to: 380, q: 3, a: 0.02, dur: 0.22, at: 0.12, g: 0.36 });
    k.tone({ f: 300, to: 620, dur: 0.06, at: 0.2, g: 0.12 });
  },
};

const swing: Record<Blade, Recipe> = {
  blade: k => {
    k.hiss({ f: k.vary(900), to: 4600, q: 2.2, a: 0.1, dur: 0.2, g: 0.5 });
    k.ring(k.vary(2300), [1, 1.51], { dur: 0.3, at: 0.1, g: 0.035 });
  },
  blunt: k => {
    k.hiss({ f: k.vary(220), to: 900, q: 1.5, a: 0.14, dur: 0.26, g: 0.8 });
    k.tone({ f: 85, to: 130, a: 0.1, dur: 0.22, g: 0.2 });
  },
  claw: k => { for (let i = 0; i < 3; i++) k.hiss({ f: k.vary(1500, 0.15), to: 4200, q: 3, a: 0.03, dur: 0.09, at: i * 0.055, g: 0.42 }); },
};

/** What a harmful spell does. Each kind has two sets, so that a team's spells don't all sound alike. */
const spell: Record<Element, [Recipe, Recipe]> = {
  fire: [
    k => { k.hiss({ type: 'lowpass', f: 300, to: 2400, a: 0.16, dur: 0.7, g: 0.6 }); k.tone({ f: 80, to: 48, dur: 0.6, g: 0.5 }); },
    k => { gun.flame(k, {}); k.tone({ f: 340, to: 70, dur: 0.5, g: 0.22, type: 'sawtooth', cut: 700 }); },
  ],
  storm: [
    k => {
      for (let i = 0; i < 9; i++) k.hiss({ f: k.vary(3800, 0.4), q: 1.5, dur: 0.035, at: i * 0.045 + Math.random() * 0.03, g: 0.42 });
      k.tone({ f: 118, dur: 0.5, g: 0.2, type: 'sawtooth', cut: 1500 });
    },
    k => { k.hiss({ type: 'highpass', f: 1800, dur: 0.09, g: 0.6 }); k.hiss({ type: 'lowpass', f: 1500, to: 70, dur: 1.1, at: 0.05, g: 0.75 }); k.tone({ f: 70, to: 32, dur: 0.8, at: 0.05, g: 0.45 }); },
  ],
  venom: [
    k => { for (let i = 0; i < 7; i++) { const f = k.vary(330, 0.45); k.tone({ f, to: f * 2, dur: 0.08, at: i * 0.075, g: 0.22 }); } k.hiss({ f: 5200, q: 0.8, a: 0.1, dur: 0.7, g: 0.13 }); },
    k => { k.hiss({ f: 700, to: 260, q: 3, a: 0.06, dur: 0.6, g: 0.55 }); k.tone({ f: 190, to: 75, a: 0.05, dur: 0.6, g: 0.32 }); k.tone({ f: 260, to: 540, dur: 0.07, at: 0.38, g: 0.17 }); },
  ],
  void: [
    k => { k.tone({ f: 45, to: 190, a: 0.3, dur: 0.42, g: 0.5, type: 'sawtooth', cut: 520 }); k.tone({ f: 900, to: 60, dur: 0.6, at: 0.38, g: 0.32, type: 'sawtooth', cut: 2600 }); k.tone({ f: 62, to: 30, dur: 0.7, at: 0.38, g: 0.6 }); },
    k => { k.tone({ f: 233, a: 0.12, dur: 0.8, g: 0.16, type: 'square', cut: 1700 }); k.tone({ f: 237, a: 0.12, dur: 0.8, g: 0.16, type: 'square', cut: 1700 }); k.hiss({ f: 2400, q: 6, a: 0.1, dur: 0.7, g: 0.32 }); k.tone({ f: 58, dur: 0.7, g: 0.42 }); },
  ],
  shard: [
    k => { for (let i = 0; i < 7; i++) k.ring(k.vary(1700, 0.35), GLASS, { dur: 0.22, at: i * 0.05, g: 0.13 }); k.hiss({ type: 'highpass', f: 4500, dur: 0.35, g: 0.12 }); },
    k => { for (let i = 0; i < 4; i++) { k.hiss({ f: 1600, to: 5200, q: 4, dur: 0.09, at: i * 0.09, g: 0.32 }); k.ring(k.vary(900, 0.1), METAL, { dur: 0.25, at: i * 0.09 + 0.07, g: 0.12 }); } },
  ],
  swarm: [
    k => { for (let i = 0; i < 4; i++) k.tone({ f: k.vary(210, 0.2), to: k.vary(265, 0.2), a: 0.2, dur: 0.85, at: i * 0.04, g: 0.12, type: 'sawtooth', cut: 1900 }); k.hiss({ f: 4200, q: 5, a: 0.2, dur: 0.8, g: 0.18 }); },
    k => { for (let i = 0; i < 14; i++) k.hiss({ f: k.vary(2900, 0.3), q: 7, dur: 0.028, at: i * 0.045, g: 0.42 }); k.tone({ f: 150, to: 190, a: 0.2, dur: 0.7, g: 0.13, type: 'sawtooth', cut: 900 }); },
  ],
  arcane: [
    k => { k.tone({ f: 420, to: 1250, a: 0.12, dur: 0.3, g: 0.2, type: 'triangle' }); k.ring(880, BELL, { dur: 0.7, at: 0.26, g: 0.2 }); k.tone({ f: 110, to: 55, dur: 0.4, at: 0.26, g: 0.4 }); },
    k => { k.tone({ f: 1400, to: 330, dur: 0.45, g: 0.22, type: 'triangle' }); k.tone({ f: 1410, to: 500, dur: 0.5, g: 0.16 }); k.hiss({ f: 2800, to: 700, q: 4, dur: 0.45, g: 0.25 }); },
  ],
};

/** Notes played by a small, muffled brass section. */
function horns(k: Kit, notes: [f: number, at: number, dur: number][], g: number, cut: number) {
  for (const [f, at, dur] of notes) for (const d of [0.997, 1.004]) k.tone({ f: f * d, at, dur, a: 0.035, g: g / 2, type: 'sawtooth', cut });
}
const drum = (k: Kit, at: number, g: number) => { k.tone({ f: 96, to: 46, at, dur: 0.5, g }); k.hiss({ type: 'lowpass', f: 420, at, dur: 0.1, g: g * 0.6 }); };
/** Air being pushed aside: it swells, then is gone. */
function rush(k: Kit, f: number, to: number, dur: number, g: number, at = 0) {
  k.hiss({ f, to, q: 1.3, a: dur * 0.6, dur, g, at });
  k.hiss({ type: 'lowpass', f: f * 0.8, to: f * 1.6, a: dur * 0.55, dur: dur * 1.3, g: g * 0.6, at });
}

export const RECIPES: Record<Sound, Recipe> = {
  'die.felt': die(k => k.tone({ f: k.vary(210), to: 120, dur: 0.05, g: 0.26 })),
  'die.die': k => { k.tone({ f: k.vary(2350, 0.12), dur: 0.024, g: 0.3, type: 'triangle' }); k.tone({ f: k.vary(3700, 0.1), dur: 0.016, g: 0.14 }); k.hiss({ f: 4800, q: 2, dur: 0.012, g: 0.25 }); },
  'die.ground': die(k => GROUND.ground(k, 0.35)), 'die.wood': die(k => GROUND.wood(k, 0.4)), 'die.stone': die(k => GROUND.stone(k, 0.35)), 'die.metal': die(k => GROUND.metal(k, 0.45)),
  'step.ground': step('ground'), 'step.wood': step('wood'), 'step.stone': step('stone'), 'step.metal': step('metal'),
  'thonk.ground': thonk('ground'), 'thonk.wood': thonk('wood'), 'thonk.stone': thonk('stone'), 'thonk.metal': thonk('metal'),
  'topple.ground': topple('ground'), 'topple.wood': topple('wood'), 'topple.stone': topple('stone'), 'topple.metal': topple('metal'),
  // Barely there on purpose.
  slup: k => { k.tone({ f: k.vary(230), to: 720, a: 0.03, dur: 0.1, g: 0.075 }); k.hiss({ f: 700, to: 2100, q: 3, a: 0.04, dur: 0.09, g: 0.05 }); },

  // Two warm notes on wooden bars, the second one higher: your turn.
  turn: k => {
    for (const [f, at, g] of [[294, 0, 0.3], [440, 0.15, 0.34]]) {
      k.tone({ f, at, a: 0.004, dur: 0.6, g });
      k.tone({ f: f * 3.93, at, dur: 0.09, g: g * 0.22 });
      k.hiss({ f: 900, q: 1.5, at, dur: 0.02, g: g * 0.4 });
    }
  },
  // One soft, low note on the same bars: dice are waiting for you. It comes with every roll, so it is barely more than a hint.
  ready: k => { k.tone({ f: 247, a: 0.008, dur: 0.32, g: 0.16 }); k.tone({ f: 247 * 3.93, dur: 0.05, g: 0.02 }); k.hiss({ f: 700, q: 1.5, dur: 0.015, g: 0.05 }); },
  // A message: two quick drops of water, the second one higher.
  note: k => {
    for (const [f, at] of [[620, 0], [930, 0.11]]) { k.tone({ f, to: f * 1.5, at, a: 0.006, dur: 0.13, g: 0.34 }); k.tone({ f: f * 2, to: f * 3, at, a: 0.004, dur: 0.06, g: 0.08 }); }
  },
  /** Even softer than picking a unit up, and a little brighter. */
  select: k => { k.tone({ f: k.vary(410, 0.04), to: 610, a: 0.012, dur: 0.07, g: 0.05 }); k.tone({ f: 1230, dur: 0.03, at: 0.035, g: 0.012 }); },

  // Banners flying past. Each lands with a thump as its words are stamped on the screen.
  'whoosh.melee': k => { rush(k, 500, 3800, 0.34, 0.6); k.ring(k.vary(1500), METAL, { at: 0.14, a: 0.05, dur: 0.75, g: 0.1 }); drum(k, 0.3, 0.6); },
  'whoosh.ranged': k => {
    rush(k, 900, 2600, 0.3, 0.45);
    for (const [at, f] of [[0.02, 2300], [0.1, 1900], [0.19, 2600]]) k.tone({ f: k.vary(f), to: f * 0.25, at, dur: 0.2, a: 0.02, g: 0.1, type: 'triangle' });
    drum(k, 0.3, 0.55);
  },
  'whoosh.won': k => { rush(k, 400, 5200, 0.42, 0.5); k.ring(1047, BELL, { at: 0.32, dur: 0.6, g: 0.07 }); drum(k, 0.34, 0.4); },
  'whoosh.lost': k => { k.hiss({ f: 1100, to: 190, q: 1.3, a: 0.35, dur: 1.3, g: 0.6 }); k.tone({ f: 130, to: 62, a: 0.3, dur: 1.2, g: 0.25 }); },
  'whoosh.start': k => { rush(k, 260, 2400, 0.55, 0.65); rush(k, 420, 3400, 0.5, 0.4, 0.1); drum(k, 0.46, 0.7); drum(k, 0.7, 0.35); },

  // A miniature on a slide. The blow comes first, and lands after 0.14 seconds.
  'wreck.cut': k => {
    k.hiss({ f: 1000, to: 5200, q: 2, a: 0.1, dur: 0.18, g: 0.5 });
    k.ring(k.vary(1500), METAL, { at: 0.13, dur: 0.8, g: 0.16 });
    k.hiss({ type: 'highpass', f: 3200, at: 0.14, dur: 0.16, g: 0.4 });
    k.tone({ f: 170, to: 70, at: 0.14, dur: 0.16, g: 0.45 });
    // The top half scrapes as it slides off.
    k.hiss({ f: 700, to: 1500, q: 2.5, a: 0.3, at: 0.32, dur: 0.55, g: 0.16 });
  },
  'wreck.break': k => {
    k.hiss({ f: 2200, to: 700, q: 1.5, dur: 0.14, g: 0.4 });
    k.hiss({ type: 'lowpass', f: 3200, to: 160, at: 0.14, dur: 0.5, g: 0.75 });
    k.tone({ f: 150, to: 40, at: 0.14, dur: 0.35, g: 0.6 });
    for (let i = 0; i < 10; i++) k.tone({ f: k.vary(1400, 0.45), at: 0.2 + Math.random() * 0.7, dur: 0.03, g: 0.13, type: 'triangle' });
  },

  // A push off the edge, then air rushing past.
  jump: k => {
    GROUND.wood(k, 0.45);
    k.hiss({ f: k.vary(420), to: 1700, q: 1.1, a: 0.12, dur: 0.24, at: 0.03, g: 0.4 });
    k.hiss({ f: 1600, to: 500, q: 1.1, a: 0.05, dur: 0.26, at: 0.24, g: 0.22 });
    k.tone({ f: k.vary(170), to: 380, a: 0.04, dur: 0.2, at: 0.02, g: 0.14, type: 'triangle' });
  },
  // One hand and one boot on a rung.
  'climb.wood': k => {
    const f = k.vary(330, 0.12);
    k.tone({ f, to: f * 0.8, dur: 0.07, g: 0.4, type: 'triangle' });
    k.hiss({ f: k.vary(900, 0.2), q: 2, dur: 0.04, g: 0.3 });
    // It creaks under the weight.
    if (Math.random() < 0.4) k.tone({ f: k.vary(520, 0.2), to: 640, a: 0.03, dur: 0.09, at: 0.05, g: 0.05, type: 'sawtooth' });
  },
  'climb.metal': k => { k.ring(k.vary(780, 0.1), METAL, { dur: 0.16, g: 0.2 }); k.hiss({ f: k.vary(1500, 0.2), q: 2, dur: 0.03, g: 0.25 }); },

  'swing.blade': swing.blade, 'swing.blunt': swing.blunt, 'swing.claw': swing.claw,
  'gun.rifle': gun.rifle, 'gun.shotgun': gun.shotgun, 'gun.laser': gun.laser, 'gun.launcher': gun.launcher, 'gun.flame': gun.flame, 'gun.spit': gun.spit,

  /** A die cut in two, and the halves falling over. */
  slice: k => {
    k.hiss({ type: 'highpass', f: 3600, to: 7000, dur: 0.12, g: 0.42 });
    k.ring(k.vary(1850), [1, 1.5, 2.2], { dur: 0.28, g: 0.12 });
    k.tone({ f: 240, to: 110, dur: 0.07, g: 0.36 });
    for (const at of [0.2, 0.27]) k.tone({ f: k.vary(1150), to: 800, dur: 0.03, at, g: 0.2, type: 'triangle' });
  },
  /** A die shot to pieces. */
  shatter: k => {
    k.hiss({ f: 1500, to: 600, q: 0.8, dur: 0.13, g: 0.65 });
    k.tone({ f: 210, to: 70, dur: 0.1, g: 0.4 });
    for (let i = 0; i < 6; i++) k.tone({ f: k.vary(1900, 0.4), dur: 0.022, at: 0.06 + Math.random() * 0.26, g: 0.15, type: 'triangle' });
  },
  parry: k => { k.ring(k.vary(1080), METAL, { dur: 0.5, g: 0.22 }); k.hiss({ type: 'highpass', f: 3800, dur: 0.03, g: 0.4 }); k.tone({ f: 170, to: 95, dur: 0.07, g: 0.3 }); },
  ricochet: k => { const f = k.vary(2700, 0.15); k.hiss({ f: 3300, dur: 0.02, g: 0.5 }); k.tone({ f, to: f * 0.36, dur: 0.34, g: 0.16 }); k.tone({ f: f * 1.02, to: f * 0.42, dur: 0.28, g: 0.09, type: 'triangle' }); k.tone({ f: 260, to: 150, dur: 0.05, g: 0.3 }); },
  /** Shrugged off: a soft, rubbery bounce with a glow to it. */
  ignore: k => { k.tone({ f: k.vary(190), to: 430, dur: 0.17, g: 0.4 }); k.ring(k.vary(660, 0.03), [1, 1.5, 2], { at: 0.05, a: 0.02, dur: 0.55, g: 0.14 }); k.hiss({ type: 'lowpass', f: 600, dur: 0.07, g: 0.3 }); },

  'spell.fire.0': spell.fire[0], 'spell.fire.1': spell.fire[1], 'spell.storm.0': spell.storm[0], 'spell.storm.1': spell.storm[1],
  'spell.venom.0': spell.venom[0], 'spell.venom.1': spell.venom[1], 'spell.void.0': spell.void[0], 'spell.void.1': spell.void[1],
  'spell.shard.0': spell.shard[0], 'spell.shard.1': spell.shard[1], 'spell.swarm.0': spell.swarm[0], 'spell.swarm.1': spell.swarm[1],
  'spell.arcane.0': spell.arcane[0], 'spell.arcane.1': spell.arcane[1],
  'bless.0': k => { [523, 659, 784, 1047].forEach((f, i) => k.ring(f, BELL, { at: i * 0.09, dur: 0.8, g: 0.15 })); },
  'bless.1': k => { [294, 440, 587, 740].forEach((f, i) => k.tone({ f: k.vary(f, 0.004), a: 0.3, dur: 1.2, at: i * 0.04, g: 0.13, type: 'triangle' })); k.hiss({ f: 1200, to: 6000, q: 3, a: 0.4, dur: 0.9, g: 0.1 }); },
  'curse.0': k => { [466, 440, 311, 233].forEach((f, i) => k.tone({ f, to: f * 0.94, a: 0.02, dur: 0.6, at: i * 0.12, g: 0.18, type: 'sawtooth', cut: 1100 })); k.tone({ f: 58, dur: 1, g: 0.32 }); },
  'curse.1': k => { k.hiss({ f: 2600, to: 240, q: 2, a: 0.5, dur: 0.8, g: 0.36 }); for (const f of [92, 98, 139]) k.tone({ f, to: f * 0.8, a: 0.3, dur: 1.1, g: 0.18, type: 'sawtooth', cut: 620 }); },
  fizzle: k => { k.tone({ f: 620, to: 150, dur: 0.35, g: 0.16, type: 'triangle' }); k.hiss({ f: 4200, to: 1100, q: 1.5, dur: 0.45, g: 0.2 }); for (let i = 0; i < 4; i++) k.hiss({ f: 3000, q: 5, dur: 0.02, at: 0.12 + i * 0.09, g: 0.2 }); },
  mend: k => { [392, 494, 587].forEach((f, i) => k.tone({ f, a: 0.04, dur: 0.5, at: i * 0.1, g: 0.17, type: 'triangle' })); k.hiss({ f: 2600, q: 6, dur: 0.03, g: 0.16 }); k.hiss({ f: 2600, q: 6, dur: 0.03, at: 0.09, g: 0.16 }); },

  // A spell being spoken. It swells and then breaks off, because nobody knows yet whether it works.
  'cast.harm': k => {
    for (const f of [82, 123, 164]) k.tone({ f, to: f * 1.5, a: 0.55, dur: 0.95, g: 0.17, type: 'sawtooth', cut: 900 });
    k.hiss({ f: 380, to: 2900, q: 2.2, a: 0.65, dur: 0.85, g: 0.35 });
    k.ring(311, BELL, { at: 0.05, a: 0.03, dur: 0.9, g: 0.1 });
  },
  'cast.gift': k => {
    for (const f of [262, 393, 524]) k.tone({ f, to: f * 1.5, a: 0.5, dur: 0.95, g: 0.12, type: 'triangle' });
    k.hiss({ f: 1800, to: 6400, q: 3, a: 0.6, dur: 0.85, g: 0.22 });
    k.ring(784, BELL, { at: 0.05, a: 0.03, dur: 0.9, g: 0.09 });
  },

  // Somebody is only thinking of a spell: a breath of the sounds above, without their swell.
  'muse.harm': k => {
    for (const f of [82, 123]) k.tone({ f, a: 0.22, dur: 0.85, g: 0.15, type: 'sawtooth', cut: 520 });
    k.hiss({ f: 420, to: 1100, q: 3, a: 0.3, dur: 0.75, g: 0.16 });
    k.ring(311, BELL, { at: 0.08, a: 0.04, dur: 0.7, g: 0.06 });
  },
  'muse.gift': k => {
    for (const f of [262, 393]) k.tone({ f, a: 0.22, dur: 0.85, g: 0.11, type: 'triangle' });
    k.hiss({ f: 2200, to: 4200, q: 4, a: 0.3, dur: 0.75, g: 0.1 });
    k.ring(784, BELL, { at: 0.08, a: 0.04, dur: 0.7, g: 0.06 });
  },

  /** A shield of tokens goes up against a spell. */
  ward: k => { k.ring(k.vary(392, 0.02), GLASS, { a: 0.03, dur: 0.8, g: 0.24 }); k.tone({ f: 196, to: 147, a: 0.05, dur: 0.5, g: 0.28 }); k.hiss({ f: 1500, to: 700, q: 3, dur: 0.25, g: 0.25 }); },
  /** More tokens go into one. */
  surge: k => { [330, 440, 660].forEach((f, i) => k.tone({ f, to: f * 1.25, at: i * 0.08, a: 0.03, dur: 0.35, g: 0.22, type: 'triangle' })); k.hiss({ f: 900, to: 3600, q: 3, a: 0.25, dur: 0.4, g: 0.2 }); },
  /** It could have gone either way. */
  wild: k => { [523, 392, 622, 466, 784].forEach((f, i) => k.tone({ f: k.vary(f, 0.05), at: i * 0.075, dur: 0.12, g: 0.3, type: 'triangle' })); k.hiss({ f: 2400, q: 4, at: 0.36, dur: 0.12, g: 0.25 }); },
  resolve: k => { horns(k, [[294, 0, 0.25], [392, 0.17, 0.6]], 0.26, 1500); drum(k, 0.17, 0.4); },
  falter: k => { k.tone({ f: 330, to: 262, dur: 0.28, g: 0.3, type: 'triangle' }); k.tone({ f: 262, to: 165, at: 0.22, dur: 0.5, g: 0.32, type: 'triangle' }); },
  /** They stay, whatever it costs. */
  grim: k => { drum(k, 0, 0.5); drum(k, 0.26, 0.6); horns(k, [[147, 0.02, 0.8], [220, 0.02, 0.8]], 0.2, 700); },
  counter: k => { k.hiss({ f: 1300, to: 4200, q: 2, a: 0.05, dur: 0.13, g: 0.45 }); k.ring(k.vary(1250), METAL, { at: 0.1, dur: 0.5, g: 0.22 }); k.tone({ f: 200, to: 90, at: 0.1, dur: 0.1, g: 0.4 }); },
  dash: k => { rush(k, 600, 3000, 0.22, 0.45); rush(k, 800, 3600, 0.2, 0.35, 0.16); },
  emerge: k => { k.tone({ f: 73, to: 110, a: 0.35, dur: 0.75, g: 0.35 }); rush(k, 300, 2100, 0.5, 0.4); k.ring(233, BELL, { at: 0.4, dur: 0.7, g: 0.12 }); },

  boom: k => {
    k.hiss({ type: 'highpass', f: 1500, dur: 0.06, g: 0.6 });
    k.hiss({ type: 'lowpass', f: 2600, to: 75, dur: 1.25, g: 0.9 });
    k.tone({ f: 100, to: 27, dur: 0.95, g: 0.85 });
    // Dirt coming down again.
    for (let i = 0; i < 12; i++) k.hiss({ f: k.vary(1300, 0.5), q: 2, dur: 0.035, at: 0.3 + Math.random() * 0.8, g: 0.12 });
  },
  /** A mine that was stepped over. */
  click: k => { k.hiss({ f: 2900, q: 5, dur: 0.02, g: 0.3 }); k.hiss({ f: 2100, q: 5, dur: 0.02, at: 0.08, g: 0.22 }); },
  crash: k => { k.hiss({ type: 'lowpass', f: 1500, to: 130, dur: 0.4, g: 0.65 }); k.tone({ f: 130, to: 42, dur: 0.3, g: 0.6 }); for (let i = 0; i < 4; i++) k.hiss({ f: k.vary(1500, 0.4), q: 2, dur: 0.04, at: 0.12 + i * 0.07, g: 0.15 }); },

  /** Somebody thinking with their mouth shut: a buzz from the throat, and the few pitches that get out through a nose. */
  hum: (k, v) => {
    const { ctx, t0 } = k, f = v.pitch ?? 150, two = Math.random() < 0.35, dur = two ? 0.95 : 0.7 + Math.random() * 0.35;
    const throat = ctx.createOscillator(), shake = ctx.createOscillator(), wide = ctx.createGain(), env = ctx.createGain();
    throat.type = 'sawtooth';
    const p = throat.frequency;
    p.setValueAtTime(f * 0.96, t0);
    p.linearRampToValueAtTime(f * (two ? 0.94 : 1.07), t0 + dur * 0.35);
    p.linearRampToValueAtTime(f * (two ? 1.16 : 0.9), t0 + dur);
    shake.frequency.value = 5.2; wide.gain.value = f * 0.008;
    shake.connect(wide).connect(p);
    const g = env.gain;
    g.setValueAtTime(0.0001, t0);
    g.linearRampToValueAtTime(1, t0 + 0.11);
    if (two) { g.linearRampToValueAtTime(0.25, t0 + dur * 0.42); g.linearRampToValueAtTime(1, t0 + dur * 0.58); }
    g.setValueAtTime(1, t0 + dur - 0.24);
    g.linearRampToValueAtTime(0.0001, t0 + dur);
    for (const [at, q, loud] of [[270, 1.2, 0.17], [1000, 5, 0.03], [2200, 7, 0.012]]) {
      const nose = ctx.createBiquadFilter(), mix = ctx.createGain();
      nose.type = at < 500 ? 'lowpass' : 'bandpass';
      nose.frequency.value = at; nose.Q.value = q; mix.gain.value = loud;
      throat.connect(nose).connect(mix).connect(env);
    }
    env.connect(k.out);
    for (const o of [throat, shake]) { o.start(t0); o.stop(t0 + dur + 0.05); }
  },

  // "Ah-ha!" and "Oho!": a short one, then a longer one that jumps up.
  'cry.move.0': cry(p => [{ at: 0, dur: 0.15, f: [p, p * 1.06], v: 'ah', g: 0.75 }, { at: 0.19, dur: 0.42, f: [p * 1.4, p * 1.75, p * 1.3], v: 'ah', h: true }]),
  'cry.move.1': cry(p => [{ at: 0, dur: 0.15, f: [p, p * 1.05], v: 'oh', g: 0.75 }, { at: 0.19, dur: 0.46, f: [p * 1.6, p * 1.5, p], v: 'oh', h: true }]),
  // "Grrrrr!" and "Hmph!", both with the mouth shut.
  'cry.attack.0': (k, v) => growl(k, k.vary((v.pitch ?? 150) * 0.62, 0.04), 0.85, 27),
  'cry.attack.1': (k, v) => {
    growl(k, k.vary((v.pitch ?? 150) * 0.95, 0.04), 0.3, 34);
    // The rest of the breath, out through the nose.
    k.hiss({ f: 1100, to: 600, q: 1.2, at: 0.22, a: 0.03, dur: 0.26, g: 0.3 });
  },

  scream: k => {
    const buffer = clipOf();
    if (!buffer) return;
    const src = k.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(k.out);
    src.start(k.t0);
  },

  triumph: (k, v) => {
    if (!v.whole) { drum(k, 0, 0.4); horns(k, [[392, 0, 0.22], [523, 0.16, 0.7]], 0.26, 1900); return; }
    for (const [at, g] of [[0, 0.5], [0.34, 0.35], [0.51, 0.55]]) drum(k, at, g);
    horns(k, [[262, 0, 0.3], [392, 0.17, 0.3], [523, 0.34, 0.3], [659, 0.51, 1.3], [523, 0.51, 1.3], [392, 0.51, 1.3]], 0.2, 2100);
  },
  loss: (k, v) => {
    if (!v.whole) { horns(k, [[220, 0, 0.45], [175, 0.3, 0.9]], 0.24, 700); k.tone({ f: 87, a: 0.05, dur: 1.1, g: 0.22 }); return; }
    k.ring(147, BELL, { dur: 2.4, g: 0.34 });
    horns(k, [[220, 0.15, 0.7], [208, 0.6, 0.7], [175, 1.05, 1.7], [147, 1.05, 1.7]], 0.22, 650);
    k.tone({ f: 73, a: 0.2, dur: 2.6, g: 0.26 });
  },
};

/** Evens out how loud the recipes come out, measured with `LEVELS=1 npx playwright test sound`. */
export const LEVEL: Partial<Record<Sound, number>> = {
  'die.felt': 1.6, 'die.die': 1.6, 'die.ground': 1.6, 'die.wood': 1.5, 'die.stone': 1.8, slup: 0.5,
  'thonk.ground': 1.4, 'thonk.wood': 1.3, 'thonk.stone': 1.5,
  'swing.blade': 1.5, 'swing.blunt': 0.7, 'swing.claw': 2.6, slice: 2, shatter: 2.6, parry: 1.2, ricochet: 2,
  'gun.rifle': 2, 'gun.shotgun': 1.2, 'gun.laser': 3.2, 'gun.launcher': 0.55, 'gun.flame': 1.9, 'gun.spit': 3.2,
  'spell.fire.1': 1.7, 'spell.storm.0': 3, 'spell.storm.1': 0.55, 'spell.venom.0': 1.8, 'spell.void.0': 0.4, 'spell.void.1': 0.8,
  'spell.shard.0': 1.5, 'spell.shard.1': 1.9, 'spell.swarm.1': 1.7, 'spell.arcane.0': 0.55, 'spell.arcane.1': 2,
  'bless.0': 0.6, 'bless.1': 0.6, 'curse.0': 0.7, 'curse.1': 0.65, fizzle: 2, click: 5, scream: 0.6, hum: 0.4, 'cry.move.0': 0.7, 'cry.move.1': 0.6, 'cry.attack.0': 0.58, 'cry.attack.1': 0.6, triumph: 0.5, loss: 0.5, turn: 0.8,
};

/** How much of a sound comes back from the walls of the room. Anything else gets a little. */
export const echo = (s: Sound) => (/^(turn|boom|whoosh|wreck|triumph|loss|bless|curse|spell|cast|muse|crash)/.test(s) ? 0.4 : /^(gun|parry|ricochet|ignore|mend|ward|surge|wild|resolve|falter|grim|counter|dash|emerge)/.test(s) ? 0.2 : /^(hum|cry|slup|select)/.test(s) ? 0.04 : 0.07);
