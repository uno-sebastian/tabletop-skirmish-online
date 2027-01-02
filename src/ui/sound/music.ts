import { noiseOf } from './kit';

/** Pitches in hertz. Everything is in D minor, so any of it goes with any other. */
const CHORDS = [[146.8, 174.6, 220], [116.5, 146.8, 174.6], [98, 146.8, 233.1], [130.8, 164.8, 196], [110, 164.8, 220], [87.3, 130.8, 174.6]];
const PLUCKS = [293.7, 349.2, 392, 440, 523.3, 587.3];
/** How far ahead notes are written down, and how often, in seconds. */
const AHEAD = 2.5, EVERY = 1;
const pick = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)];

/** What the music is for: moving units around, shooting, melee, or a spell that has been cast and isn't settled yet. */
export type Scene = 'calm' | 'ranged' | 'melee' | 'magic';
type Fight = Exclude<Scene, 'calm'>;

/** One sixteenth in seconds. All of them share the beat, so that one can take over from the other on it. */
const STEP = 60 / 126 / 4, BEAT = STEP * 4, BAR = STEP * 16;
/** How slowly a fight dies away. After five times this, in seconds, it is gone. */
const FADE = 1.1;
/** One note. `at` counts sixteenths from the start of the bar. Without a `type` it is noise around `f`. */
export interface Note { at: number; f: number; to?: number; dur: number; loud: number; type?: OscillatorType; cut?: number; a?: number }

/** The lowest note of each bar. Shooting moves on like the chords do, melee grinds on next to the same note, and magic hangs in the air and slips half a step to either side. */
const ROOTS: Record<Fight, number[]> = { ranged: [73.4, 73.4, 58.3, 65.4, 73.4, 73.4, 87.3, 65.4], melee: [36.7, 36.7, 38.9, 36.7, 36.7, 36.7, 32.7, 38.9], magic: [73.4, 73.4, 77.8, 69.3] };
const up = (f: number, half: number) => f * 2 ** (half / 12);

/** How loud each is at 100%, set by ear, but for magic: that one only by measuring. */
const LOUD: Record<Fight, number> = { ranged: 1.17, melee: 0.575, magic: 1 };

/** One bar of music. Shooting is quick and bright, melee is slow, heavy and nearly all bass, and magic shimmers over a heartbeat, waiting for what will come of it. */
export function bar(fight: Fight, n: number): Note[] {
  const root = ROOTS[fight][n % ROOTS[fight].length], third = root === 73.4 ? 3 : 4, run = [0, third, 7, third, 12, 7, third, 7], out: Note[] = [], last = n % 4 === 3;
  const on = (steps: number[], f: (at: number, i: number) => Omit<Note, 'at'>) => steps.forEach((at, i) => out.push({ at, ...f(at, i) }));
  const every = (k: number, from = 0) => Array.from({ length: Math.ceil((16 - from) / k) }, (_, i) => from + i * k);
  if (fight === 'ranged') {
    on(every(2), at => ({ f: root, dur: 0.2, loud: at % 8 ? 0.06 : 0.09, type: 'sawtooth', cut: 480 }));
    on(every(1), at => ({ f: up(root * 4, run[at % 8]), dur: 0.11, loud: at % 4 ? 0.014 : 0.024, type: 'sawtooth', cut: 1700 }));
    on([0, 8], () => ({ f: 110, to: 46, dur: 0.24, loud: 0.15, type: 'sine' }));
    on(last ? [3, 6, 11, 13, 14, 15] : [3, 6, 11], () => ({ f: 150, to: 82, dur: 0.22, loud: 0.08, type: 'sine' }));
    on([4, 12], () => ({ f: 1700, dur: 0.13, loud: 0.1 }));
    on(every(2, 1), () => ({ f: 7500, dur: 0.045, loud: 0.05 }));
    return out;
  }
  if (fight === 'magic') {
    // A minor chord with a seventh that doesn't belong, so it never comes to rest.
    const shimmer = [0, 7, 11, 14, 15, 14, 11, 7];
    on([0, 3, 8, 11], at => ({ f: at % 8 ? 84 : 96, to: 44, dur: 0.34, loud: at % 8 ? 0.1 : 0.15, type: 'sine' }));
    on([0], () => ({ f: root, dur: 1.95, loud: 0.1, type: 'sine', a: 0.25 }));
    for (const h of [0, 7, 11]) for (const d of [0.996, 1.005]) on([0], () => ({ f: up(root * 2, h) * d, dur: 2.1, loud: 0.024, type: 'sawtooth', cut: 720, a: 0.9 }));
    on(every(2), (at, i) => ({ f: up(root * 8, shimmer[(i + n * 3) % 8]), dur: 0.55, loud: at % 8 ? 0.026 : 0.036, type: 'triangle', cut: 3600, a: 0.02 }));
    // Each one answered an octave higher, like an echo.
    on(every(4, 3), (_, i) => ({ f: up(root * 16, shimmer[(i * 2 + n) % 8]), dur: 0.4, loud: 0.011, type: 'sine', cut: 6000, a: 0.03 }));
    on([last ? 4 : 8], () => ({ f: 2100, dur: last ? 1.4 : 0.9, loud: last ? 0.045 : 0.028, a: last ? 1.1 : 0.6 }));
    return out;
  }
  on([0, 3, 6, 8, 11, 14], at => ({ f: root, dur: 0.42, loud: at % 8 ? 0.15 : 0.2, type: 'sine', a: 0.01 }));
  // Small speakers can't play notes this low. The octave above lets them hint at it.
  for (const d of [0.994, 1.006]) on([0, 2, 3, 6, 8, 10, 11, 14], at => ({ f: root * 2 * d, dur: 0.24, loud: at % 8 ? 0.055 : 0.08, type: 'sawtooth', cut: 260 }));
  on([0, 4, 8, 12], () => ({ f: 125, to: 36, dur: 0.3, loud: 0.24, type: 'sine' }));
  on(last ? [0, 7, 10, 13, 14, 15] : [0, 7, 10], at => ({ f: 78, to: 41, dur: 0.6, loud: at ? 0.12 : 0.18, type: 'sine' }));
  on([4, 12], () => ({ f: 900, dur: 0.16, loud: 0.06 }));
  if (n % 2 === 0) for (const h of [12, 19, 24]) on([0], () => ({ f: up(root, h), dur: 1.5, loud: 0.05, type: 'sawtooth', cut: 420, a: 0.05 }));
  return out;
}

/**
 * Endless background music. Between fights it is quiet and never repeats exactly: wind, a low drone, slow chords, and drums far away.
 * A fight puts a beat on top and pushes all that into the background, see `turn`.
 */
export class Music {
  private bus: GainNode;
  private own: AudioScheduledSourceNode[] = [];
  private timer = 0;
  private next: { chord: number; drum: number; pluck: number };
  /** How loud the player wants each kind. */
  private volume: Record<Scene, GainNode>;
  /** Everything that goes on between fights. */
  private calm: GainNode;
  /** The fight that is on, if any: where its notes go, when its next bar starts, and which one that is. */
  private fight: { kind: Fight; bus: GainNode; at: number; n: number } | null = null;
  /** The beat of the last fight, which can still be heard until then. */
  private beat = { at: 0, until: 0 };

  constructor(private ctx: BaseAudioContext, out: AudioNode, scene: Scene = 'calm', /** How long it takes to fade in, in seconds. */ rise = 5) {
    const t = ctx.currentTime;
    this.bus = ctx.createGain();
    this.bus.gain.setValueAtTime(0, t);
    this.bus.gain.linearRampToValueAtTime(1, t + rise);
    this.bus.connect(out);
    const part = () => { const g = ctx.createGain(); g.connect(this.bus); return g; };
    this.volume = { calm: part(), ranged: part(), melee: part(), magic: part() };
    this.calm = ctx.createGain();
    this.calm.connect(this.volume.calm);
    this.next = { chord: t + 1, drum: t + 7, pluck: t + 10 };
    this.wind();
    for (const f of [73.4, 73.7, 110.1]) this.drone(f, f > 100 ? 0.018 : 0.032);
    this.turn(scene);
    this.write();
    this.timer = window.setInterval(() => this.write(), EVERY * 1000);
  }

  private sway(p: AudioParam, hz: number, by: number) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.value = hz; g.gain.value = by;
    o.connect(g).connect(p);
    o.start();
    this.own.push(o);
  }
  private wind() {
    const { ctx } = this, src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseOf(ctx); src.loop = true;
    band.type = 'bandpass'; band.frequency.value = 420; band.Q.value = 1.1; g.gain.value = 0.026;
    this.sway(band.frequency, 0.07, 190); this.sway(g.gain, 0.11, 0.014);
    src.connect(band).connect(g).connect(this.calm);
    src.start();
    this.own.push(src);
  }
  private drone(f: number, loud: number) {
    const { ctx } = this, o = ctx.createOscillator(), low = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = f; low.frequency.value = 230; g.gain.value = loud;
    this.sway(low.frequency, 0.045, 80);
    o.connect(low).connect(g).connect(this.calm);
    o.start();
    this.own.push(o);
  }

  private note(f: number, at: number, a: number, dur: number, loud: number, type: OscillatorType, cut: number, to = f) {
    const { ctx } = this, o = ctx.createOscillator(), low = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, at);
    if (to !== f) o.frequency.exponentialRampToValueAtTime(to, at + dur);
    low.frequency.value = cut;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(loud, at + a);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(low).connect(g).connect(this.calm);
    o.start(at); o.stop(at + dur + 0.1);
  }

  private play(n: Note, start: number, bus: AudioNode) {
    const { ctx } = this, at = start + n.at * STEP, g = ctx.createGain(), f = ctx.createBiquadFilter(), a = n.a ?? 0.004;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(n.loud, at + a);
    g.gain.exponentialRampToValueAtTime(0.0001, at + n.dur);
    let src: AudioScheduledSourceNode;
    if (n.type) {
      const o = src = ctx.createOscillator();
      o.type = n.type; o.frequency.setValueAtTime(n.f, at);
      if (n.to) o.frequency.exponentialRampToValueAtTime(n.to, at + n.dur);
      f.frequency.value = n.cut ?? 2000;
      o.connect(f);
      o.start(at);
    } else {
      const b = src = ctx.createBufferSource();
      b.buffer = noiseOf(ctx); b.loop = true;
      f.type = 'bandpass'; f.frequency.value = n.f;
      b.connect(f);
      b.start(at, Math.random());
    }
    f.connect(g).connect(bus);
    src.stop(at + n.dur + 0.05);
  }

  setLevel(scene: Scene, v: number) { this.volume[scene].gain.setTargetAtTime(v, this.ctx.currentTime, 0.03); }

  /** Changes what the music is for. A fight starts at once, or on the next beat of the one before it, and fades away slowly. */
  turn(scene: Scene) {
    const was = this.fight, t = this.ctx.currentTime;
    if (scene === (was?.kind ?? 'calm')) return;
    let at = t + 0.05;
    if (was) this.beat = { at: was.at, until: t + FADE * 5 };
    if (t < this.beat.until) at += (((this.beat.at - at) % BEAT) + BEAT) % BEAT;
    if (was) {
      const { bus } = was, slow = scene === 'calm';
      bus.gain.setTargetAtTime(0, slow ? t : at, slow ? FADE : 0.06);
      window.setTimeout(() => bus.disconnect(), 9000);
    }
    this.calm.gain.setTargetAtTime(scene === 'calm' ? 1 : 0.15, t, scene === 'calm' ? 1.6 : 0.3);
    this.fight = null;
    if (scene === 'calm') return;
    const bus = this.ctx.createGain();
    bus.gain.value = LOUD[scene];
    bus.connect(this.volume[scene]);
    this.fight = { kind: scene, bus, at, n: 0 };
    this.write();
  }

  /** Writes down everything that starts within the next moments. */
  private write() {
    const now = this.ctx.currentTime, end = now + AHEAD, n = this.next;
    // After a pause, go on from here rather than catching up.
    for (const k of ['chord', 'drum', 'pluck'] as const) n[k] = Math.max(n[k], now + 0.05);
    for (; n.chord < end; n.chord += 10 + Math.random() * 4) for (const f of pick(CHORDS)) for (const d of [0.998, 1.003]) this.note(f * d, n.chord + Math.random() * 0.6, 4, 13, 0.017, 'sawtooth', 620);
    for (; n.drum < end; n.drum += 9 + Math.random() * 9) for (const [at, loud] of pick([[[0, 1], [0.75, 0.6]], [[0, 0.8], [0.5, 0.5], [0.75, 0.9]], [[0, 1]]])) this.note(82, n.drum + at, 0.006, 0.9, 0.13 * loud, 'sine', 400, 44);
    for (; n.pluck < end; n.pluck += 4 + Math.random() * 8) if (Math.random() < 0.7) this.note(pick(PLUCKS), n.pluck, 0.01, 2.6, 0.022, 'triangle', 1400);
    const f = this.fight;
    if (!f) return;
    while (f.at < now) { f.at += BAR; f.n++; }
    for (; f.at < end; f.at += BAR, f.n++) for (const k of bar(f.kind, f.n)) this.play(k, f.at, f.bus);
  }

    stop() {
    clearInterval(this.timer);
    const t = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(0, t, 0.3);
    for (const o of this.own) o.stop(t + 2);
    window.setTimeout(() => this.bus.disconnect(), 2500);
  }
}
