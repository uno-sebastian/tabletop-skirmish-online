import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { AIS } from '../../src/ai';
import { playMatch } from '../../src/ai/match';
import { MINIS, OLD_MINIS } from '../../src/data/minis';
import { cleanTeam } from '../../src/data/storage';
import { BUILTIN } from '../../src/data/teams';
import { containerOf } from '../../src/ui/table/assets';
import { Group, Object3D, Vector3 } from 'three';
import { RUINS, TOWERS, container, isContainer, makeTerrain, wallsOf } from '../../src/engine/terrain';
import { WALLS } from '../../src/engine/walls';
import { trace } from '../../scripts/trace';
import type { GameState } from '../../src/engine/types';
import { dist } from '../../src/engine/geometry';
import { clash, journey, moved, newLines, part, why } from '../../src/ui/rolls';

describe('dice on the table', () => {
  const steps: [GameState, GameState][] = [];
  for (const [i, t] of BUILTIN.entries()) playMatch([AIS[0], AIS[1]], [t, BUILTIN[(i + 1) % 3]], 11 + i, (a, _, b) => { steps.push([a, b]); });

  test('new log lines are found, even after the log is cut short', () => {
    for (const [a, b] of steps) expect(a.log.concat(newLines(a, b)).slice(-b.log.length)).toEqual(b.log);
    const full = Array.from({ length: 250 }, (_, i) => ({ k: 'info' as const, text: `line ${i}` })), s = steps[0][0], more = [{ k: 'info' as const, text: 'new' }];
    expect(newLines({ ...s, log: full }, { ...s, log: [...full, ...more].slice(1) })).toEqual(more);
  });
  test('what a roll is for never says how it went', () => {
    const lines = steps.flatMap(([a, b]) => newLines(a, b)).filter(l => l.dice);
    expect(lines.length).toBeGreaterThan(100);
    for (const l of lines) expect(why(l.text)).not.toMatch(/\d+ (hit|wound)|passes|fails|ignores|recovers|and falls|holds firm|fizzles|AP\(|to hit/);
    expect(why('Bo casts Hex, which fizzles')).toBe('Bo casts Hex');
    expect(why('Bo jumps and falls')).toBe('Bo jumps');
  });
  test('every defence follows the attack it answers', () => {
    let answers = 0;
    for (const [a, b] of steps) {
      let open = false;
      for (const l of newLines(a, b)) {
        const p = part(l.text);
        if (p === 'start') open = true;
        else if (p === 'answer') { expect(open, l.text).toBe(true); answers++; }
      }
    }
    expect(answers).toBeGreaterThan(50);
  });
  test('a fight is announced once for each pair of units, with the right sides', () => {
    const seen = { melee: 0, ranged: 0 };
    for (const [a, b] of steps) {
      const c = clash(a, b), lines = newLines(a, b), hits = lines.find(l => / at .*, \d+ hits?$/.test(l.text));
      if (a.pending[0]?.t === 'strikeBack') expect(c).toBeNull();
      else if (hits && !a.active?.targets.length) expect(c, hits.text).not.toBeNull();
      if (!c) continue;
      seen[c.kind]++;
      expect(c.a.owner).not.toBe(c.b.owner);
      expect(lines).toContain(c.line);
      if (a.active?.foe) expect(c.b.id).toBe(a.active.foe);
      if (c.kind === 'ranged') expect(c.line.text).toContain(` at ${c.b.def.name}, `);
    }
    expect(seen.melee).toBeGreaterThan(3);
    expect(seen.ranged).toBeGreaterThan(10);
  });
  test('units walk from where they stood to where they ended', () => {
    let walks = 0;
    for (const [a, b] of steps) {
      const j = journey(a, b, null);
      if (!j) continue;
      walks++;
      expect(dist(j.path.pts[0], j.unit.models[0])).toBeLessThan(1e-6);
      const end = b.units.find(u => u.id === j.unit.id)!.models[0];
      // After a melee the charger steps back a little.
      expect(dist(j.path.pts[j.path.pts.length - 1], end)).toBeLessThan(3);
    }
    expect(walks).toBeGreaterThan(20);
  });
  test('losses stay hidden until the dice have landed', () => {
    for (const [a, b] of steps) expect(moved(a, b).units.map(u => u.models.length)).toEqual(a.units.map(u => u.models.length));
  });
});

describe('miniatures', () => {
  test('no two kinds of unit in a team look the same', () => {
    for (const t of BUILTIN) {
      const looks = new Map(t.units.map(u => [u.name, `${u.mini}/${u.paint}`]));
      expect(new Set(looks.values()).size).toBe(looks.size);
      for (const u of t.units) expect(Object.keys(MINIS)).toContain(u.mini);
    }
  });
  test('every pose has its model', () => {
    for (const f of Object.values(MINIS).flatMap(m => m.files)) expect(existsSync(`src/models/${f}.obj`), f).toBe(true);
  });
  test('teams that name a miniature from an earlier version get its replacement', () => {
    for (const [old, now] of Object.entries(OLD_MINIS)) {
      expect(Object.keys(MINIS)).toContain(now);
      expect(cleanTeam({ name: 't', units: [{ name: 'x', models: 1, weapons: [], mini: old }] })!.units[0].mini).toBe(now);
    }
  });
  test('unknown ones are dropped from other people\'s teams', () => {
    const u = { name: 'x', models: 1, weapons: [] };
    const clean = (mini: unknown, paint: unknown) => cleanTeam({ name: 't', units: [{ ...u, mini, paint }] })!.units[0];
    expect(clean('krogg', 'moss')).toMatchObject({ mini: 'krogg', paint: 'moss' });
    for (const bad of ['constructor', '../x', 5, null, ['krogg']]) { expect(clean(bad, bad)).not.toHaveProperty('mini'); expect(clean(bad, bad)).not.toHaveProperty('paint'); }
  });
});

describe('buildings', () => {
  const file = (f: string) => `src/models/terrain/${f}.obj`;
  test('rules use the real size of each model', () => {
    for (const [f, [hw, hh]] of Object.entries(RUINS)) {
      const v = readFileSync(file(f), 'utf8').split('\n').filter(l => l.startsWith('v ')).map(l => l.split(' ').map(Number));
      const half = (i: number) => (Math.max(...v.map(p => p[i])) - Math.min(...v.map(p => p[i]))) / 50.8;
      expect(Math.abs(half(1) - hw), f).toBeLessThan(0.03);
      expect(Math.abs(half(3) - hh), f).toBeLessThan(0.03);
    }
  });
  test('the walls in the rules are the walls of the models', () => {
    // If this fails, a model has changed: run `npm run walls`.
    for (const f of Object.keys(RUINS)) expect(WALLS[f], f).toEqual(trace(readFileSync(file(f), 'utf8')));
  });
  test('walls turn and mirror together with the model on the table', () => {
    for (const turn of [0, 1, 2, 3]) for (const flip of [false, true]) {
      // The same groups as `Scenery.building`.
      const spin = new Group(), mirror = new Group(), at = new Object3D();
      spin.position.set(20, 0, 10); spin.rotation.y = turn * Math.PI / 2; mirror.scale.x = flip ? -1 : 1;
      spin.add(mirror); mirror.add(at);
      const walls = wallsOf({ kind: 'ruin', x: 20, y: 10, hw: 3, hh: 3, art: 'ruin-c', turn, ...(flip ? { flip } : {}) });
      WALLS['ruin-c'].forEach(([x, y, w, h], i) => {
        at.position.set(x, 0, y);
        spin.updateMatrixWorld(true);
        const p = at.getWorldPosition(new Vector3());
        expect(walls[i].x).toBeCloseTo(p.x, 5); expect(walls[i].y).toBeCloseTo(p.z, 5);
        expect([walls[i].hw, walls[i].hh]).toEqual(turn % 2 ? [h, w] : [w, h]);
      });
    }
  });
  test('every container has a container model of exactly its size', () => {
    const seen = new Set<string>();
    for (let i = 1; i < 200; i++) for (const t of makeTerrain({ rng: i * 7919 })) if (isContainer(t)) seen.add(containerOf(2 * Math.max(t.hw, t.hh), 2 * Math.min(t.hw, t.hh)));
    expect(seen.size).toBe(5);
    for (const file of seen) {
      const v = readFileSync(`src/models/terrain/${file}.obj`, 'utf8').split('\n').filter(l => l.startsWith('v ')).map(l => l.split(' ').slice(1).map(Number));
      const size = [0, 1, 2].map(k => (Math.max(...v.map(p => p[k])) - Math.min(...v.map(p => p[k]))) / 25.4), [long, wide] = file.slice(10).split('x').map(Number);
      expect(size[0]).toBeCloseTo(long, 2); expect(size[1]).toBeCloseTo(container(0, 0, 1, 1).h!, 2); expect(size[2]).toBeCloseTo(wide, 2);
    }
  });
  test('every ruin and tower has a model, and its mirror image across the board is turned half way round', () => {
    for (let i = 1; i < 60; i++) {
      const all = makeTerrain({ rng: i * 7919 });
      for (const t of all) {
        if (t.kind !== 'ruin' && t.h !== 4) continue;
        expect([...Object.keys(RUINS), ...TOWERS]).toContain(t.art);
        const twin = all.find(o => Math.abs(o.x + t.x - 48) < 1e-6 && Math.abs(o.y + t.y - 48) < 1e-6)!;
        expect((twin.turn! - t.turn! + 4) % 4).toBe(2);
        expect(!!twin.flip).toBe(!!t.flip);
      }
    }
  });
});
