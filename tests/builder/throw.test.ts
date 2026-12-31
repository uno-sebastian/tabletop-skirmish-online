import { describe, expect, test } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { Dice, FACES, JOLT, SHAKE, SLAM, TRAY, earlier, mishap, normalOf, rail, shaking, simulate, sortedSize, trayDie, wells, type Prop, type Throw } from '../../src/ui/table/throw';

/** Repeatable stand-in for Math.random. */
const seeded = (a: number) => () => (a = (a * 16807) % 2147483647) / 2147483647;

/** How far the top side of a die leans at the end of a throw, in degrees. */
const lean = (t: Throw, n: number, i: number) => {
  const up = new Vector3(0, 1, 0).applyQuaternion(new Quaternion().fromArray(t.data, ((t.frames - 1) * n + i) * 7 + 3).invert());
  return Math.acos(Math.min(1, Math.max(...up.toArray().map(Math.abs)))) * 57.3;
};
/** Every die that counts lies flat and shows the number the game rolled, inside the tray. */
function landed(t: Throw, values: number[]) {
  const n = values.length;
  values.forEach((v, i) => {
    const o = ((t.frames - 1) * n + i) * 7, q = new Quaternion().fromArray(t.data, o + 3);
    const height = (b: number) => normalOf(b).clone().applyQuaternion(q).y;
    if (t.bad.has(i)) expect(lean(t, n, i)).toBeGreaterThan(5);
    else { expect(lean(t, n, i)).toBeLessThan(7); expect([1, 2, 3, 4, 5, 6].reduce((a, b) => (height(b) > height(a) ? b : a))).toBe(v); }
    const p = new Vector3().fromArray(t.data, o);
    expect(Math.abs(p.x)).toBeLessThan(TRAY.w / 2);
    expect(Math.abs(p.z)).toBeLessThan(TRAY.d / 2);
    expect(p.y).toBeGreaterThan(0);
  });
}
const middle = (d: Dice) => d.bodies.reduce((s, b) => ({ x: s.x + b.position.x / d.bodies.length, y: s.y + b.position.y / d.bodies.length, z: s.z + b.position.z / d.bodies.length }), { x: 0, y: 0, z: 0 });

describe('dice throws', () => {
  test('every die lands on the number the game rolled, inside the tray', () => {
    for (let s = 1; s <= 12; s++) {
      const values = Array.from({ length: 1 + (s * 5) % 24 }, (_, i) => ((i * 5 + s) % 6) + 1), n = values.length;
      const t = simulate(values, { x: (s % 4) / 3, z: (s % 3) - 1 }, new Dice(n, undefined, seeded(s)));
      landed(t, values);
    }
  });
  test('real dice: opposite sides add up to seven', () => expect([0, 2, 4].map(i => FACES[i] + FACES[i + 1])).toEqual([7, 7, 7]));
  test('sorted dice sit in their own box and never overlap', () => {
    const values = Array.from({ length: 40 }, (_, i) => (i < 22 ? 6 : (i % 5) + 1)), at = wells(values, 0.78);
    at.forEach((p, i) => {
      expect(Math.floor((p.x + TRAY.w / 2) / (TRAY.w / 6)) + 1).toBe(values[i]);
      for (const q of at.slice(i + 1)) expect(Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y), Math.abs(p.z - q.z))).toBeGreaterThan(0.77);
    });
  });
});

describe('dice sizes', () => {
  test('16 mm is as it always was, and the others are in proportion if there is room', () => {
    for (const n of [1, 8, 9, 40]) expect(trayDie(n, 16)).toBe(n > 8 ? 0.78 : 1);
    expect(trayDie(3, 12)).toBeCloseTo(12 / 16);
    expect(trayDie(3, 50)).toBeCloseTo(50 / 16);
    for (const n of [5, 12, 40]) { expect(trayDie(n, 50)).toBeLessThan(50 / 16); expect(trayDie(n, 50)).toBeGreaterThan(trayDie(n, 16)); }
  });
  test('mini and jumbo dice land on the number the game rolled, inside the tray', () => {
    for (const mm of [12, 50]) for (const n of [1, 3, 6, 14]) {
      const values = Array.from({ length: n }, (_, i) => (i % 6) + 1);
      landed(simulate(values, { x: 0.6, z: 0.3 }, new Dice(n, trayDie(n, mm), seeded(n * 31))), values);
    }
  });
  test('sorted, they stay in their own boxes', () => {
    for (const n of [1, 4, 10, 40]) {
      const values = Array(n).fill(4), size = sortedSize(values, trayDie(n, 50)), at = wells(values, size);
      at.forEach((p, i) => {
        expect(Math.abs(p.x - TRAY.w / 12) + size / 2).toBeLessThan(TRAY.w / 12 + 1e-6);
        expect(Math.abs(p.z) + size / 2).toBeLessThan(TRAY.d / 2);
        for (const q of at.slice(i + 1)) expect(Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y), Math.abs(p.z - q.z))).toBeGreaterThan(size * 0.99);
      });
      expect(sortedSize(values, trayDie(n, 16))).toBe(trayDie(n, 16));
    }
  });
});

describe('dice in the hand', () => {
  const pick = (n: number, seed = 3) => { const d = new Dice(n, undefined, seeded(seed)); d.step(1); d.carry(-4, 0); d.step(0.6); return d; };

  test('they are lifted, follow the hand, trail behind it and swing past when it stops', () => {
    for (const n of [1, 6, 40]) {
      const d = pick(n);
      expect(middle(d).x).toBeCloseTo(-4, 0);
      expect(middle(d).y).toBeGreaterThan(1.2);
      for (let i = 1; i <= 18; i++) { d.carry(-4 + i * 0.4, 0); d.step(1 / 60); }
      expect(middle(d).x).toBeLessThan(2.6);
      let furthest = -9;
      for (let i = 0; i < 40; i++) { d.step(1 / 60); furthest = Math.max(furthest, middle(d).x); }
      expect(furthest).toBeGreaterThan(3.4);
      d.step(1);
      expect(middle(d).x).toBeCloseTo(3.2, 0);
    }
  });
  test('put down gently, even beside the tray, they fall back in and can be picked up again', () => {
    for (const [x, z] of [[2, 0], [-11, 0], [0, -8], [10, 5]]) {
      const d = pick(7);
      for (let i = 1; i <= 30; i++) { d.carry(-4 + (x + 4) * i / 30, z * i / 30); d.step(1 / 60); }
      d.step(0.5); d.drop(); d.step(3);
      for (const b of d.bodies) { expect(Math.abs(b.position.x)).toBeLessThan(TRAY.w / 2); expect(Math.abs(b.position.z)).toBeLessThan(TRAY.d / 2); expect(b.position.y).toBeLessThan(3); }
      d.carry(0, 0); d.step(0.6);
      expect(middle(d).y).toBeGreaterThan(1.2);
    }
  });
  test('thrown from anywhere in any direction, they leave from where they were, that way, and land on the rolled numbers', () => {
    let s = 1;
    for (const n of [1, 5, 18, 40]) for (const [x, z] of [[-4, 0], [6, 2], [-11, -3], [2, -8]]) for (const to of [{ x: 30, z: 0 }, { x: -25, z: 8 }, { x: 5, z: -60 }, { x: 0, z: 8 }]) {
      const d = pick(n, ++s), values = Array.from({ length: n }, (_, i) => ((i * 5 + s) % 6) + 1);
      d.carry(x, z); d.step(0.6);
      const from = d.bodies.map(b => [b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w]);
      const t = d.fling(values, to), mean = (f: number, k: number) => values.reduce((a, _, i) => a + t.data[(f * n + i) * 7 + k] / n, 0);
      from.forEach((at, i) => at.forEach((v, k) => expect(t.data[i * 7 + k]).toBeCloseTo(v, 4)));
      if (Math.abs(x) < 5 && z === 0) expect((mean(3, 0) - mean(0, 0)) * to.x + (mean(3, 2) - mean(0, 2)) * to.z).toBeGreaterThan(0);
      landed(t, values);
      expect(t.frames).toBeGreaterThan(20);
    }
  });
});

describe('dice thrown for the player', () => {
  const quats = (d: Dice) => d.bodies.map(b => new Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w));
  const turns = (t: Throw, n: number) => { let a = 0; for (let k = n; k < t.frames * n; k++) a += new Quaternion().fromArray(t.data, (k - n) * 7 + 3).angleTo(new Quaternion().fromArray(t.data, k * 7 + 3)); return a / n / Math.PI / 2; };
  /** Shakes the dice as the tray does. Returns how often each has turned over in the hand. */
  const shake = (d: Dice, way: number) => {
    let a = 0, jolts = 0;
    for (let t = 0; t < SHAKE; t += 1 / 60) {
      const h = shaking(t, way), was = quats(d);
      d.carry(h.x, h.z, h.over);
      if (t >= jolts * JOLT) { jolts++; d.jolt(); }
      d.step(1 / 60);
      quats(d).forEach((q, i) => { a += q.angleTo(was[i]); });
    }
    return a / d.bodies.length / Math.PI / 2;
  };
  test('they are shaken and whirl about three times as much as in a plain throw, and still show the rolled numbers', () => {
    for (const n of [1, 4, 10]) {
      let wild = 0, plain = 0, bad = 0;
      for (let s = 1; s <= 20; s++) {
        const values = Array.from({ length: n }, (_, i) => ((i * 5 + s) % 6) + 1), a = new Dice(n, undefined, seeded(s * 771)), b = new Dice(n, undefined, seeded(s * 771));
        a.step(1); b.step(1);
        wild += shake(a, s);
        const t = simulate(values, { x: 0.8, z: (s % 3) / 3 - 0.3 }, a);
        landed(t, values);
        wild += turns(t, n); bad += t.bad.size;
        plain += turns(b.fling(values, { x: 17, z: 0 }), n);
      }
      expect(wild / plain).toBeGreaterThan(2.7);
      expect(bad / n / 20).toBeLessThan(0.03);
    }
  });
  test('how they tumble has nothing to do with what was rolled', () => {
    const go = (v: number) => simulate([v, v, v], { x: 0.8, z: 0.2 }, new Dice(3, undefined, seeded(9)));
    const a = go(1), b = go(6);
    expect(a.frames).toBe(b.frames);
    for (let k = 0; k < a.frames * 3; k++) for (let c = 0; c < 3; c++) expect(a.data[k * 7 + c]).toBe(b.data[k * 7 + c]);
  });
});

/** Something that can't be moved. */
const fixed = (x: number, y: number, z: number, hx: number, hy: number, hz: number): Prop => ({ key: 'x', x, y, z, mass: 0, parts: [{ x: 0, y: 0, z: 0, hx, hy, hz }] });
/** A miniature, as the table describes it: a wide base and a slim figure. */
const mini = (key: string, x: number, z: number, y = 0): Prop => ({ key, x, y: y + 0.45, z, mass: 0.5, parts: [{ x: 0, y: -0.385, z: 0, hx: 0.47, hy: 0.065, hz: 0.47 }, { x: 0, y: 0.3, z: 0, hx: 0.28, hy: 0.75, hz: 0.28 }] });
const crate = (key: string, x: number, z: number): Prop => ({ key, x, y: 0.8, z, mass: 1.3, parts: [{ x: 0, y: 0.2, z: 0, hx: 2.5, hy: 1, hz: 1.25 }] });
/** How far the thing leans at the end, in degrees, and whether it stayed on the table. */
const fallen = (t: Throw, key: string) => {
  const d = t.props.get(key)!, o = d.length - 7, q = new Quaternion().fromArray(d, o + 3);
  for (const k of [0, 2]) { expect(d[o + k]).toBeGreaterThan(0); expect(d[o + k]).toBeLessThan(48); }
  expect(d[o + 1]).toBeGreaterThan(-0.1);
  return Math.acos(Math.min(1, new Vector3(0, 1, 0).applyQuaternion(q).y)) * 57.3;
};
describe('dice among miniatures and scenery', () => {
  const at = (s: number, speed: number, props: Prop[], n = 4) => { const d = new Dice(n, 1.25, seeded(s * 31), props); d.gather(24, 30); d.step(0.3); return d.fling(Array.from({ length: n }, (_, i) => (i % 6) + 1), { x: 0, z: -speed }); };
  test('miniatures in the way are knocked over, and those out of the way never move', () => {
    let over = 0, bad = 0;
    for (let s = 1; s <= 10; s++) {
      const t = at(s, 30, [mini('a', 23.4, 20), mini('b', 24.6, 20), mini('c', 24, 18), mini('far', 5, 44)]);
      expect(t.props.has('far')).toBe(false);
      for (const k of t.props.keys()) over += +(fallen(t, k) > 45);
      bad += t.bad.size;
    }
    expect(over).toBeGreaterThan(10);
    expect(bad / 40).toBeLessThan(0.15);
  });
  test('a container is shoved, and what stands on it goes along', () => {
    let shoved = 0;
    for (let s = 1; s <= 6; s++) {
      const t = at(s, 40, [crate('box', 24, 20), mini('top', 24, 20, 2)], 8), d = t.props.get('box');
      if (d) { fallen(t, 'box'); shoved += +(Math.hypot(d[d.length - 7] - d[0], d[d.length - 5] - d[2]) > 0.3); }
    }
    expect(shoved).toBeGreaterThan(3);
  });
  test('dice come down fast, much faster than in the tray, and reach further into the crowd', () => {
    const first = (t: Throw) => t.knocks.find(k => !k.die)!.frame / 60;
    let time = 0, speed = 0, far = 0;
    for (let s = 1; s <= 10; s++) {
      const d = new Dice(4, 1.25, seeded(s * 31), []);
      d.gather(24, 40); d.step(0.3);
      const from = middle(d), t = d.fling([1, 2, 3, 4], { x: 0, z: -30 });
      time += first(t) / SLAM.pace / 10;
      speed += Math.max(...t.knocks.map(k => k.speed)) / 10;
      far += (from.z - [0, 1, 2, 3].reduce((a, i) => a + t.data[((t.frames - 1) * 4 + i) * 7 + 2] / 4, 0)) / 10;
    }
    expect(time).toBeLessThan(0.25);
    expect(speed).toBeGreaterThan(25);
    expect(far).toBeGreaterThan(10);
  });
  test('every track starts where the thing stood, and is as long as the throw', () => {
    const t = at(3, 30, [mini('a', 24, 20), mini('b', 24.8, 19)]);
    expect(t.props.size).toBeGreaterThan(0);
    for (const d of t.props.values()) { expect(d).toHaveLength(t.frames * 7); expect(d[1]).toBeCloseTo(0.45, 1); expect(d[6]).toBeGreaterThan(0.99); }
  });
});

describe('dice that don\'t count', () => {
  test('small handfuls nearly always lie flat, and a last try always counts', () => {
    let bad = 0;
    for (let s = 1; s <= 40; s++) bad += simulate([1, 2, 3, 4], { x: (s % 4) / 3, z: (s % 3) - 1 }, new Dice(4, undefined, seeded(s * 77))).bad.size;
    expect(bad / 160).toBeLessThan(0.08);
    for (let s = 1; s <= 4; s++) expect(simulate(Array(30).fill(2), { x: 0.5, z: 0 }, new Dice(30, undefined, seeded(s)), true).bad.size).toBe(0);
  });
  test('a die that leans on something has to be thrown again', () => {
    // Wedged between a step and the wall behind it, there is no room to lie flat.
    const gutter = [fixed(22, 0.25, 24, 1.4, 0.25, 20), fixed(26, 3, 24, 1.4, 3, 20)];
    let tilted = 0;
    for (let s = 1; s <= 12; s++) {
      const d = new Dice(1, 1.25, seeded(s * 9), gutter);
      d.gather(24, 24); d.step(0.3);
      tilted += +(d.fling([4], { x: 3, z: 0 }).bad.has(0));
    }
    expect(tilted).toBeGreaterThan(0);
  });
  test('over the battlefield no die is ever lost, however hard it is thrown at the edge or past it', () => {
    let s = 1, bad = 0, all = 0;
    for (const n of [1, 3, 12]) for (const [x, z] of [[24, 3], [24, -5], [-5, -5], [52, 30], [30, 53]]) for (const to of [{ x: 0, z: -40 }, { x: 40, z: 10 }, { x: -30, z: 30 }]) {
      const d = new Dice(n, 1.25, seeded(++s), []), values = Array.from({ length: n }, (_, i) => (i % 6) + 1);
      d.gather(x, z); d.step(0.3);
      const t = d.fling(values, to);
      bad += t.bad.size; all += n;
      values.forEach((v, i) => {
        const o = ((t.frames - 1) * n + i) * 7;
        for (const k of [0, 2]) { expect(t.data[o + k]).toBeGreaterThan(0); expect(t.data[o + k]).toBeLessThan(48); }
        expect(t.data[o + 1]).toBeGreaterThan(0.4);
        if (!t.bad.has(i)) expect(normalOf(v).clone().applyQuaternion(new Quaternion().fromArray(t.data, o + 3)).y).toBeGreaterThan(0.99);
      });
    }
    expect(bad / all).toBeLessThan(0.05);
  });
  test('put down beside the battlefield, dice come back to it, as they do in the tray', () => {
    const d = new Dice(3, 1.25, seeded(4), []);
    d.gather(-5, 52); d.step(0.3); d.drop(); d.step(3);
    for (const b of d.bodies) { expect(b.position.x).toBeGreaterThan(0); expect(b.position.z).toBeLessThan(48); expect(b.position.y).toBeLessThan(1); }
  });
  test('dice bounce off scenery', () => {
    const wall = fixed(24, 3, 20, 24, 3, 1);
    for (let s = 1; s <= 5; s++) {
      const d = new Dice(4, 1.25, seeded(s), [wall]);
      d.gather(24, 30); d.step(0.3);
      const t = d.fling([1, 2, 3, 4], { x: 0, z: -30 });
      for (let i = 0; i < 4; i++) expect(t.data[((t.frames - 1) * 4 + i) * 7 + 2]).toBeGreaterThan(21);
    }
  });
  test('those that have landed fit on the rail, however many there are', () => {
    for (const n of [1, 5, 39]) { const r = rail(n); expect(r.at).toHaveLength(n); for (const p of r.at) expect(Math.abs(p.x) + r.size / 2).toBeLessThan(TRAY.w / 2); }
  });
  test('a swing counts even when its points are far apart, and a stop is a stop', () => {
    const from = (...p: [number, number][]) => earlier(p.map(([x, t]) => ({ x, y: 0, t })), 70).x;
    expect(from([0, 0], [10, 20], [20, 40], [30, 60], [40, 80])).toBeCloseTo(5);
    expect(from([0, 0], [80, 80], [80, 81])).toBeCloseTo(11);
    // However long the hand waited before it swung, the swing is just as fast.
    for (const wait of [300, 2000, 6000]) expect(from([0, 0], [300, wait], [300, wait + 1])).toBeCloseTo(93);
    // Two points far apart, let go at the second: all of the swing's last part counts.
    expect(from([0, 0], [300, 5000])).toBeCloseTo(90);
    expect(from([0, 0], [300, 300], [300, 900])).toBeCloseTo(300);
    expect(from([7, 0])).toBe(7);
  });
  test('the reason is said in words', () => {
    expect(mishap(1)).toBe('1 die is not lying flat');
    expect(mishap(2)).toBe('2 dice are not lying flat');
  });
});
