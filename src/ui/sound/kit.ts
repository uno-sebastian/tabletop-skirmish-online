/** Seconds of noise that every hiss, thud and gust is cut from. */
const NOISE = 2;
const noises = new WeakMap<BaseAudioContext, AudioBuffer>();
/** White noise, made once for each audio context. */
export function noiseOf(ctx: BaseAudioContext): AudioBuffer {
  let b = noises.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, NOISE * ctx.sampleRate, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noises.set(ctx, b);
  }
  return b;
}

/** `at` is when it starts, `a` how long it takes to swell, `dur` how long it lasts in all, in seconds. `g` is loudness, up to 1. */
interface Shape { at?: number; a?: number; dur: number; g: number }
export interface Tone extends Shape { f: number; to?: number; type?: OscillatorType; /** Muffles the tone above this pitch. */ cut?: number }
export interface Hiss extends Shape { f: number; to?: number; q?: number; type?: BiquadFilterType }

/** The few building blocks that every sound is made of. */
export class Kit {
  constructor(readonly ctx: BaseAudioContext, readonly out: AudioNode, readonly t0: number) {}

  /** A little different every time, so that repeats don't sound like a machine. */
  vary(v: number, by = 0.08) { return v * (1 + (Math.random() * 2 - 1) * by); }

  private env({ at = 0, a = 0.002, dur, g }: Shape): GainNode {
    const n = this.ctx.createGain(), t = this.t0 + at;
    n.gain.setValueAtTime(0.0001, t);
    n.gain.linearRampToValueAtTime(Math.max(0.0001, g), t + a);
    n.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, a + 0.01));
    n.connect(this.out);
    return n;
  }
  private slide(p: AudioParam, f: number, to: number | undefined, at: number, dur: number) {
    p.setValueAtTime(f, this.t0 + at);
    if (to) p.exponentialRampToValueAtTime(to, this.t0 + at + dur);
  }

  tone(o: Tone) {
    const osc = this.ctx.createOscillator(), at = o.at ?? 0, env = this.env(o);
    osc.type = o.type ?? 'sine';
    this.slide(osc.frequency, o.f, o.to, at, o.dur);
    if (o.cut) {
      const low = this.ctx.createBiquadFilter();
      low.frequency.value = o.cut;
      osc.connect(low).connect(env);
    } else osc.connect(env);
    osc.start(this.t0 + at);
    osc.stop(this.t0 + at + o.dur + 0.05);
  }
  hiss(o: Hiss) {
    const src = this.ctx.createBufferSource(), band = this.ctx.createBiquadFilter(), at = o.at ?? 0;
    src.buffer = noiseOf(this.ctx);
    src.loop = true;
    band.type = o.type ?? 'bandpass';
    band.Q.value = o.q ?? 1;
    this.slide(band.frequency, o.f, o.to, at, o.dur);
    src.connect(band).connect(this.env(o));
    src.start(this.t0 + at, Math.random() * NOISE);
    src.stop(this.t0 + at + o.dur + 0.05);
  }
  /** Something hard that rings: each part is a multiple of the lowest pitch, and the high ones die first. */
  ring(f: number, parts: number[], o: Shape) {
    parts.forEach((p, i) => this.tone({ ...o, f: f * p, dur: o.dur / (1 + i * 0.45), g: o.g / (1 + i * 0.6) }));
  }
}
