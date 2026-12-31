import { afterEach, describe, expect, test, vi } from 'vitest';
import { BoxGeometry, BufferAttribute, Group, Vector3, type BufferGeometry } from 'three';
import { AIS } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { BUILTIN } from '../../src/data/teams';
import { choose, chosen } from '../../src/ui/colors';
import { duel, fallen, fate } from '../../src/ui/rolls';
import { ranks, turning } from '../../src/ui/table/stage';
import { Flight, fleeTime, toddle } from '../../src/ui/table/flee';
import { cut, shards, wreckTime } from '../../src/ui/table/wreck';

const model = () => { const g = new BoxGeometry(1, 2, 1, 2, 3, 2); g.setAttribute('color', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(0.5), 3)); return g; };
const area = (g: BufferGeometry) => {
  const p = g.getAttribute('position'), ix = g.index, n = ix?.count ?? p.count, at = (i: number) => new Vector3().fromBufferAttribute(p, ix ? ix.getX(i) : i);
  let a = 0;
  for (let i = 0; i < n; i += 3) a += at(i + 1).sub(at(i)).cross(at(i + 2).sub(at(i))).length() / 2;
  return a;
};

describe('destroying a miniature', () => {
  test('a cut leaves nothing out, and each half on its own side', () => {
    const g = model(), n = new Vector3(0.4, 0.9, 0.1).normalize(), at = new Vector3(0, 0.1, 0), halves = cut(g, n, at);
    expect(area(halves[0]) + area(halves[1])).toBeCloseTo(area(g), 4);
    halves.forEach((h, i) => {
      const p = h.getAttribute('position');
      expect(p.count).toBeGreaterThan(0);
      for (let k = 0; k < p.count; k++) expect(new Vector3().fromBufferAttribute(p, k).sub(at).dot(n) * (i ? -1 : 1)).toBeGreaterThan(-1e-5);
    });
  });
  test('shards add up to the whole model', () => {
    let a = 3;
    const g = model(), all = shards(g, 9, () => (a = (a * 16807) % 2147483647) / 2147483647);
    expect(all.length).toBeGreaterThan(2);
    expect(all.reduce((s, x) => s + area(x.geo), 0)).toBeCloseTo(area(g), 4);
  });
  test('the survivors stand behind those that fall, and nobody is hidden right behind another', () => {
    for (let lost = 1; lost <= 4; lost++) for (let left = 1; lost + left <= 5; left++) {
      const at = ranks(lost, left), front = at.filter(p => !p.back), back = at.filter(p => p.back);
      expect([front.length, back.length]).toEqual([lost, left]);
      for (const b of back) for (const f of front) expect(Math.abs(b.x - f.x)).toBeGreaterThanOrEqual(0.5);
    }
  });
  test('there is time to look at them first', () => { expect(wreckTime(1)).toBeGreaterThan(3500); expect(wreckTime(12)).toBeLessThan(7000); });
  test('losses in a melee are cut, shots break, and those who ran are left alone', () => {
    const seen = new Set<string | null>();
    let ran = 0;
    for (const [i, t] of BUILTIN.entries()) playMatch([AIS[0], AIS[0]], [t, BUILTIN[(i + 1) % BUILTIN.length]], 3 + i, (a, _, b) => {
      for (const f of fallen(a, b)) {
        const how = fate(a, b, f), d = duel(a, b);
        seen.add(how);
        for (const l of f.losses) if (l.ran) { ran++; expect(l.left).toBe(0); }
        if (f.losses.every(l => l.ran)) expect(how).toBeNull(); else if (d) expect(how).toBe(d.kind === 'melee' ? 'cut' : 'break');
      }
    });
    expect(seen.has('cut') && seen.has('break')).toBe(true);
    expect(ran).toBeGreaterThan(0);
  });
  test('those who run hop from side to side, all the way out of the picture, before the slide ends', () => {
    expect(toddle(0.5).tip).toBeCloseTo(-toddle(1.5).tip);
    expect(toddle(0.5).tip).toBeGreaterThan(0.1);
    for (const n of [0, 1, 2]) expect(toddle(n).up).toBeCloseTo(0);
    for (const of of [1, 5]) for (let i = 0; i < of; i++) {
      const g = new Group(), half = 9, home = -half + 1 + i;
      let steps = 0, last = home;
      g.userData.tall = 1.5;
      const f = new Flight(g, i, () => half, () => steps++);
      for (let t = 0; t < fleeTime(of) / 1000; t += 1 / 60) {
        g.position.set(home, 0, 0);
        f.tick(t);
        expect(g.position.x).toBeGreaterThanOrEqual(last - 1e-9);
        expect(g.position.y).toBeGreaterThanOrEqual(0);
        last = g.position.x;
        // First everyone can have a look at them.
        if (t < 1.2) { expect(f.turning).toBe(true); expect(last).toBe(home); }
      }
      expect(last).toBeGreaterThan(half);
      expect(g.visible).toBe(false);
      expect(steps).toBeGreaterThan(6);
    }
  });
});

test('miniatures on a slide turn without a jerk, then stop one by one, each facing the player', () => {
  for (let i = 0; i < 12; i++) {
    expect(turning(i, 0)).toEqual({ angle: i * 0.8, sway: 1 });
    let last = turning(i, 0).angle, pace = 0.9;
    for (let t = 0.05; t < 30; t += 0.05) {
      const { angle } = turning(i, t), now = (angle - last) / 0.05;
      expect(now).toBeGreaterThan(-1e-9);
      expect(Math.abs(now - pace)).toBeLessThan(0.05);
      if (t < 12) expect(now).toBeCloseTo(0.9);
      last = angle; pace = now;
    }
    // 0.4 is how they stand for players who want less motion.
    const end = turning(i, 22);
    expect(turning(i, 1e6)).toEqual(end);
    expect(end.sway).toBe(0);
    expect(Math.cos(end.angle - 0.4)).toBeCloseTo(1);
  }
});

describe('player colours', () => {
  afterEach(() => vi.unstubAllGlobals());
  test('you are blue and they are red, until you choose. Both can never be the same', () => {
    const box = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v) });
    expect(chosen()).toEqual(['blue', 'red']);
    choose(0, 'red');
    expect(chosen()).toEqual(['red', 'blue']);
    choose(1, 'black');
    expect(chosen()).toEqual(['red', 'black']);
    choose(1, 'url(evil)');
    expect(chosen()).toEqual(['red', 'black']);
    box.set('wargame.colors', 'green,green');
    expect(chosen()).toEqual(['green', 'red']);
  });
});
