import { noiseOf } from './kit';

/** Pitches in hertz. Everything is in D minor, so any of it goes with any other. */
const CHORDS = [[146.8, 174.6, 220], [116.5, 146.8, 174.6], [98, 146.8, 233.1], [130.8, 164.8, 196], [110, 164.8, 220], [87.3, 130.8, 174.6]];
const PLUCKS = [293.7, 349.2, 392, 440, 523.3, 587.3];
/** How far ahead notes are written down, and how often, in seconds. */
const AHEAD = 2.5, EVERY = 1;
const pick = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)];

/** Quiet, endless background music: wind, a low drone, slow chords, and drums far away. It never repeats exactly. */
export class Music {
  private bus: GainNode;
  private own: AudioScheduledSourceNode[] = [];
  private timer = 0;
  private next: { chord: number; drum: number; pluck: number };

  constructor(private ctx: AudioContext, out: AudioNode) {
    const t = ctx.currentTime;
    this.bus = ctx.createGain();
    this.bus.gain.setValueAtTime(0, t);
    this.bus.gain.linearRampToValueAtTime(1, t + 5);
    this.bus.connect(out);
    this.next = { chord: t + 1, drum: t + 7, pluck: t + 10 };
    this.wind();
    for (const f of [73.4, 73.7, 110.1]) this.drone(f, f > 100 ? 0.018 : 0.032);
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
    src.connect(band).connect(g).connect(this.bus);
    src.start();
    this.own.push(src);
  }
  private drone(f: number, loud: number) {
    const { ctx } = this, o = ctx.createOscillator(), low = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = f; low.frequency.value = 230; g.gain.value = loud;
    this.sway(low.frequency, 0.045, 80);
    o.connect(low).connect(g).connect(this.bus);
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
    o.connect(low).connect(g).connect(this.bus);
    o.start(at); o.stop(at + dur + 0.1);
  }

  /** Writes down everything that starts within the next moments. */
  private write() {
    const now = this.ctx.currentTime, end = now + AHEAD, n = this.next;
    // After a pause, go on from here rather than catching up.
    for (const k of ['chord', 'drum', 'pluck'] as const) n[k] = Math.max(n[k], now + 0.05);
    for (; n.chord < end; n.chord += 10 + Math.random() * 4) for (const f of pick(CHORDS)) for (const d of [0.998, 1.003]) this.note(f * d, n.chord + Math.random() * 0.6, 4, 13, 0.017, 'sawtooth', 620);
    for (; n.drum < end; n.drum += 9 + Math.random() * 9) for (const [at, loud] of pick([[[0, 1], [0.75, 0.6]], [[0, 0.8], [0.5, 0.5], [0.75, 0.9]], [[0, 1]]])) this.note(82, n.drum + at, 0.006, 0.9, 0.13 * loud, 'sine', 400, 44);
    for (; n.pluck < end; n.pluck += 4 + Math.random() * 8) if (Math.random() < 0.7) this.note(pick(PLUCKS), n.pluck, 0.01, 2.6, 0.022, 'triangle', 1400);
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
