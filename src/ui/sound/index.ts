import { keep, recall } from '../dom';
import type { Cue } from './cues';
import { Kit } from './kit';
import { GROUPS, baseOf, groupOf, oldLevels, readLevels, topOf, withMagic } from './levels';
import { Music, type Scene } from './music';
import { LEVEL, RECIPES, echo, type Sound, type Voice } from './recipes';

export type { Sound } from './recipes';

/** `gain` is loudness from 0 to 1, `pan` runs from -1 on the left to 1 on the right, and `delay` is in seconds. */
export interface Play extends Voice { gain?: number; pan?: number; delay?: number }

/** Loudness of effects and music, against each other. */
const EFFECTS = 1, MUSIC = 0.5;
/** The same sound twice within this many seconds is one sound. */
const APART = 0.022;
/** Sounds going on at once. Any more only cost time and turn to mud. */
const CROWD = 28;
/** While "Your turn" rings, the other player's voice is this loud, for this many milliseconds. */
const DIP = 0.85, DIP_TIME = 1000;
/** Where levels are kept. Rename it when a group's `base` changes, or old levels would count on top of the new ones. `withMagic` and `oldLevels` convert those from before. */
const LEVELS = 'levels.v4', LEVELS_3 = 'levels.v3', LEVELS_2 = 'levels.v2';
/** How long music is played to try it out, in milliseconds. */
const TRIAL = 5000;
/** The music stays with a fight for this many milliseconds after it. Attacks follow each other closely, and it shouldn't go back and forth. */
const LINGER = 6000;
/** And this long with a spell, which is over once it has been told. */
const SPELL_LINGERS = 1500;

/** Everything sounds pass on their way out: effects and echo, then a limiter so that a big fight never crackles. */
export function mixer(ctx: BaseAudioContext) {
  const out = ctx.createGain(), limit = ctx.createDynamicsCompressor(), effects = ctx.createGain(), music = ctx.createGain(), room = ctx.createConvolver();
  limit.threshold.value = -12; limit.ratio.value = 8; limit.attack.value = 0.002; limit.release.value = 0.18;
  effects.gain.value = EFFECTS; music.gain.value = MUSIC;
  const n = Math.floor(ctx.sampleRate * 1.4), hall = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = hall.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2; }
  room.buffer = hall;
  room.connect(effects);
  effects.connect(limit); music.connect(limit); limit.connect(out); out.connect(ctx.destination);
  return { out, effects, music, room };
}
type Mixer = ReturnType<typeof mixer>;

/** Puts one sound into the mix at time `t`. */
export function perform(ctx: BaseAudioContext, mix: Mixer, sound: Sound, o: Play, t: number) {
  const g = ctx.createGain(), pan = ctx.createStereoPanner(), send = ctx.createGain();
  g.gain.value = (o.gain ?? 1) * (LEVEL[sound] ?? 1);
  pan.pan.value = Math.max(-1, Math.min(1, o.pan ?? 0));
  send.gain.value = echo(sound);
  g.connect(pan).connect(mix.effects);
  pan.connect(send).connect(mix.room);
  RECIPES[sound](new Kit(ctx, g, t), o);
  return g;
}

/**
 * The game's sound. Browsers stay silent until the player has clicked or pressed something, so nothing is even set up
 * before then. Without sound support every call simply does nothing.
 */
class Speaker {
  private ctx: AudioContext | null = null;
  private mix: Mixer | null = null;
  private music: Music | null = null;
  private wanted = false;
  private busy = 0;
  private lately = new Map<Sound, number>();
  private off: boolean | null = null;
  private levels: Map<string, number> | null = null;
  /** The last sounds made, for the tests. */
  readonly heard: Sound[] = [];

  get muted() { return (this.off ??= recall('sound') === 'off'); }
  /** Can the player hear anything right now? */
  get on() { return !this.muted && this.ctx?.state === 'running'; }

  /** How loud the player wants a group of sounds: 1 is normal. */
  level(id: string) {
    if (!this.levels) {
      const kept = recall(LEVELS), third = recall(LEVELS_3);
      this.levels = kept !== null ? readLevels(kept) : withMagic(third !== null ? readLevels(third) : oldLevels(recall(LEVELS_2)));
    }
    return this.levels.get(id) ?? 1;
  }
  setLevel(id: string, v: number) {
    this.level(id);
    this.levels!.set(id, Math.max(0, Math.min(topOf(GROUPS.find(g => g.id === id)), v)));
    keep(LEVELS, JSON.stringify(Object.fromEntries(this.levels!)));
    this.balance();
  }
  resetLevels() { this.levels = new Map(); keep(LEVELS, '{}'); this.balance(); }
  private balance() {
    this.voices();
    if (!this.mix || !this.ctx) return;
    this.mix.out.gain.setTargetAtTime(this.level('all'), this.ctx.currentTime, 0.03);
    for (const g of GROUPS) if (g.music) this.music?.setLevel(g.music, this.level(g.id));
  }

  /** Waits for the player's first click or key, and keeps quiet while the page is out of sight. */
  watch() {
    for (const e of ['pointerup', 'click', 'keydown']) addEventListener(e, () => this.wake(), { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) void this.ctx?.suspend().catch(() => {}); else if (this.ctx) this.wake(); });
  }
  private wake() {
    // Some browsers only start playing a voice at a click.
    if (this.caller?.paused) this.voices();
    if (this.muted || document.hidden || this.ctx?.state === 'running') return;
    try {
      if (!this.ctx) { const ctx = new AudioContext(); this.mix = mixer(ctx); this.ctx = ctx; this.balance(); }
      this.ctx.resume().then(() => this.tune(), () => {});
    } catch (e) { console.warn('No sound', e); }
  }

  toggle() {
    this.off = !this.muted;
    keep('sound', this.off ? 'off' : 'on');
    if (this.off) void this.ctx?.suspend().catch(() => {}); else this.wake();
  }

  /**
   * The other player's voice. It isn't part of the mix: it goes on while the game's own sounds are off and while the page is
   * out of sight, because people still want to talk then.
   */
  private caller: HTMLAudioElement | null = null;
  private deaf = false;
  /** Runs while that voice makes room for the bell. */
  private dip = 0;
  /** The player doesn't want to hear the other one. */
  get ignoring() { return this.deaf; }
  set ignoring(yes: boolean) { this.deaf = yes; this.voices(); }
  /** Plays the other player's microphone, or with null no longer. */
  hear(s: MediaStream | null) {
    if (!s && !this.caller) return;
    this.caller ??= new Audio();
    this.caller.srcObject = s;
    if (!s) this.caller = null;
    this.voices();
  }
  private voices() {
    const a = this.caller, v = Math.min(1, this.level('all') * this.level('voice'));
    if (!a) return;
    a.volume = v * (this.dip ? DIP : 1);
    // Phones may leave the volume as it is, but not this.
    a.muted = this.deaf || v === 0;
    if (a.paused) a.play().catch(() => { /* Again at the next click. */ });
  }

  /** Background music, for as long as a game is on screen. */
  playMusic(yes: boolean) { this.wanted = yes; clearTimeout(this.calming); this.calming = 0; this.scene = 'calm'; this.tune(); }
  /** What the music is for right now. */
  scene: Scene = 'calm';
  private calming = 0;
  /** Changes the music along with the game. A fight is heard at once, and calm returns a little later. Call it as often as you like. */
  setScene(to: Scene) {
    if (to === 'calm') {
      if (this.scene !== 'calm') this.calming ||= window.setTimeout(() => { this.calming = 0; this.scene = 'calm'; this.music?.turn('calm'); }, this.scene === 'magic' ? SPELL_LINGERS : LINGER);
      return;
    }
    clearTimeout(this.calming);
    this.calming = 0;
    this.scene = to;
    this.music?.turn(to);
  }
  private tune() {
    if (!this.wanted) { this.music?.stop(); this.music = null; }
    else if (!this.music && this.on) this.start(this.scene);
  }
  private start(scene: Scene, rise?: number) {
    this.music = new Music(this.ctx!, this.mix!.music, scene, rise);
    this.balance();
  }
  private trial = 0;
  /** Plays a few bars of one kind of music, also in the menu, and then goes back to what was there before. */
  tryMusic(scene: Scene) {
    if (!this.on) return;
    if (this.music) this.music.turn(scene); else this.start(scene, 0.4);
    clearTimeout(this.trial);
    this.trial = window.setTimeout(() => { if (this.wanted) this.music?.turn(this.scene); else this.tune(); }, TRIAL);
  }

  play(sound: Sound, o: Play = {}) {
    const gain = (o.gain ?? 1) * baseOf(sound) * this.level(groupOf(sound));
    if (!this.on || gain < 0.02) return;
    const ctx = this.ctx!, t = ctx.currentTime + 0.005 + (o.delay ?? 0), last = this.lately.get(sound) ?? -1;
    if (this.busy >= CROWD || Math.abs(t - last) < APART) return;
    this.lately.set(sound, t);
    this.heard.push(sound);
    if (this.heard.length > 400) this.heard.shift();
    const g = perform(ctx, this.mix!, sound, { ...o, gain }, t);
    this.busy++;
    if (sound === 'turn') {
      clearTimeout(this.dip);
      this.dip = window.setTimeout(() => { this.dip = 0; this.voices(); }, DIP_TIME);
      this.voices();
    }
    // Longer than any sound lasts.
    const life = /^(die|step)/.test(sound) ? 0.6 : 3;
    window.setTimeout(() => { this.busy--; g.disconnect(); }, ((o.delay ?? 0) + life) * 1000);
  }
  /** Plays what a line of the log sounds like. */
  cue(list: Cue[], delay = 0) {
    for (const c of list) for (let i = 0; i < c.n; i++) {
      this.play(c.sound, { delay: delay + i * 0.11 + (i ? Math.random() * 0.05 : 0), gain: i ? 0.7 : 1, pan: (Math.random() - 0.5) * 0.4 });
    }
  }
}
export const speaker = new Speaker();
