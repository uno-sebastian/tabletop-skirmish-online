import { BufferAttribute, Color, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, SRGBColorSpace, ShaderMaterial } from 'three';
import type { Spell } from '../../engine/types';
import { elementOf, type Element } from '../sound/cues';

/**
 * Sparks around a Caster. A few rise from it while its player is thinking of a spell, and many more burst out once it is cast,
 * so that whoever sits across the table can tell one from the other at a glance. They are only for show.
 */

const TINTS: Record<Element | 'bless' | 'curse', string> = {
  fire: '#ff8434', storm: '#7cc6ff', venom: '#9fe03c', void: '#a566ff', shard: '#a9ecff', swarm: '#f0c030', arcane: '#6f9bff', bless: '#ffd766', curse: '#e0409c',
};
/** The color of a spell, which goes with how it sounds. */
export const tintOf = (x: Spell) => TINTS[x.kind === 'hits' ? elementOf(x) : x.kind];

/** Where one miniature stands, how wide its base is and how tall it is, in inches. */
export interface Spot { x: number; y: number; z: number; r: number; tall: number }
/** It circles its miniature. `from` and `to` are its distance from the middle and its height, at the start and at the end. */
interface Spark { at: Spot; turn: number; spin: number; from: [number, number]; to: [number, number]; size: number; age: number; life: number; color: Color; /** Stays where it is until it is taken away or its time is up. */ still: boolean; held: boolean }

const MOST = 480;
/** Sparks a second from a unit that is thinking of a spell, and how many burst out of each miniature when it casts. */
const RATE = 34, BURST = 80;
const SQUARE = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], GOLDEN = 2.39996;
const between = (a: number, b: number) => a + Math.random() * (b - a);

export class Sparks {
  readonly mesh: Mesh;
  /** How many times a burst has begun. The tests look at this. */
  bursts = 0;
  private list: Spark[] = [];
  private owed = 0;
  private lit = '';
  private at = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private paint = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private geo = new InstancedBufferGeometry();

  /** With `still` they shine without moving, for players who want less motion and for devices that can't draw fast. */
  constructor(private still: () => boolean) {
    this.geo.setAttribute('position', new BufferAttribute(new Float32Array(SQUARE), 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.setAttribute('at', this.at);
    this.geo.setAttribute('paint', this.paint);
    this.geo.instanceCount = 0;
    // Each spark is a square that always faces the viewer, whichever camera that is.
    this.mesh = new Mesh(this.geo, new ShaderMaterial({
      // Half light and half paint: light alone would turn every color white on pale ground.
      transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, toneMapped: false,
      vertexShader: `attribute vec4 at; attribute vec4 paint; varying vec2 spot; varying vec4 tint;
        void main() { spot = position.xy; tint = paint; vec4 p = modelViewMatrix * vec4(at.xyz, 1.0); p.xy += position.xy * at.w; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `varying vec2 spot; varying vec4 tint;
        void main() { float d = length(spot); if (d > 1.0) discard; float glow = (1.0 - d) * (1.0 - d); float a = tint.a * min(1.0, glow * 1.8); gl_FragColor = vec4(mix(tint.rgb, vec3(1.0), smoothstep(0.35, 0.0, d) * 0.7) * a, a * 0.6); }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }

  /** How many there are right now. */
  get count() { return this.list.length; }

  /** A spell is cast. */
  burst(spots: Spot[], tint: string) {
    if (!spots.length) return;
    this.bursts++;
    const color = this.color(tint), still = this.still(), n = Math.min(BURST, Math.floor(260 / spots.length));
    for (const at of spots) for (let i = 0; i < (still ? 16 : n); i++) {
      if (still) { this.add({ ...this.fixed(at, i, 16, color), size: 0.5, life: 1.2, held: false }); continue; }
      // Half of them race outward over the ground, and the others whirl up into the air.
      const out = i % 2 === 0;
      this.add({
        at, color, still, held: false, turn: between(0, 2 * Math.PI), spin: out ? between(-0.5, 0.5) : between(4, 6.5), size: between(0.16, 0.34), life: between(0.8, 1.3), age: out ? -between(0, 0.12) : -between(0, 0.5),
        from: [at.r * (out ? 0.9 : between(0.5, 1)), 0.1], to: out ? [at.r + between(1.4, 2.8), between(0.1, 0.9)] : [at.r * between(0.3, 1.2), at.tall + between(0.8, 2.4)],
      });
    }
  }

  /** Moves everything on. `spots` are the miniatures of the unit that is thinking of a spell, if any. Returns whether anything has changed on the table. */
  tick(dt: number, spots: Spot[], tint: string): boolean {
    const had = this.list.length, still = this.still(), key = still && spots.length ? `${tint} ${JSON.stringify(spots)}` : '';
    let fresh = false;
    if (key !== this.lit) {
      this.lit = key;
      fresh = true;
      this.list = this.list.filter(s => !s.held);
      if (key) for (const at of spots) for (let i = 0; i < 9; i++) this.add(this.fixed(at, i, 9, this.color(tint)));
    }
    if (spots.length && !still) {
      const color = this.color(tint);
      for (this.owed += dt * Math.min(90, RATE * spots.length); this.owed >= 1; this.owed--) {
        const at = spots[Math.floor(Math.random() * spots.length)];
        this.add({ at, color, still, held: false, turn: between(0, 2 * Math.PI), spin: between(0.8, 1.8), size: between(0.16, 0.34), life: between(1.1, 1.8), age: 0, from: [at.r * 1.1, 0.08], to: [at.r * between(0.7, 1.5), at.tall * between(0.7, 1.5)] });
      }
    }
    if (!had && !this.list.length) return fresh;
    for (const s of this.list) s.age += dt;
    this.list = this.list.filter(s => s.held || s.age < s.life);
    this.draw();
    return fresh || !still || this.list.some(s => !s.held) || had !== this.list.length;
  }

  private add(s: Spark) { if (this.list.length < MOST) this.list.push(s); }
  private color(tint: string) { const c = new Color(tint), { r, g, b } = c.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace); return new Color().setRGB(r, g, b); }
  /** One of `n` that hang in the air around a miniature. */
  private fixed(at: Spot, i: number, n: number, color: Color): Spark {
    const p: [number, number] = [at.r, 0.15 + (at.tall * i) / n];
    return { at, color, turn: i * GOLDEN, spin: 0, from: p, to: p, size: 0.28, age: 0, life: Infinity, still: true, held: true };
  }
  private draw() {
    let n = 0;
    for (const s of this.list) {
      if (s.age < 0) continue;
      const k = s.life === Infinity ? 0 : s.age / s.life, e = 1 - (1 - k) * (1 - k), r = s.from[0] + (s.to[0] - s.from[0]) * e, a = s.turn + s.spin * s.age;
      this.at.setXYZW(n, s.at.x + Math.cos(a) * r, s.at.y + s.from[1] + (s.to[1] - s.from[1]) * e, s.at.z + Math.sin(a) * r, s.size);
      this.paint.setXYZW(n++, s.color.r, s.color.g, s.color.b, s.still ? 0.9 * (1 - k * k) : Math.min(1, k * 8, (1 - k) * 2.2));
    }
    this.geo.instanceCount = n;
    this.at.needsUpdate = this.paint.needsUpdate = true;
    this.mesh.visible = n > 0;
  }
  dispose() { this.geo.dispose(); (this.mesh.material as ShaderMaterial).dispose(); }
}
