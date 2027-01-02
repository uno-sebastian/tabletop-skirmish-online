import { expect, test } from 'vitest';
import type { GameState, Unit } from '../../src/engine/types';
import { RARE, screams, type Fall } from '../../src/ui/rolls';
import { scene } from '../helpers';

const loss = (unit: Unit): Fall => ({ owner: unit.owner, losses: [{ unit, models: 1, left: 0, ran: false }], fled: false });

test('both screens of an online game agree on the scream, and it stays rare', () => {
  const s = scene({ p: 0, at: { x: 10, y: 10 } }, { p: 1, at: { x: 10, y: 18 } });
  let n = 0;
  const all = 10_000;
  for (let i = 0; i < all; i++) {
    const host: GameState = { ...s, seq: i, log: [{ k: 'dice', p: 0, dice: [1 + i % 6], need: undefined, text: 'U0 shoots' }] };
    // What the guest gets: sent as text, and without the seed of the dice.
    const guest: GameState = { ...JSON.parse(JSON.stringify(host)), rng: 0 }, yes = screams(host, loss(host.units[1]));
    expect(screams(guest, loss(guest.units[1]))).toBe(yes);
    n += +yes;
  }
  expect(n / all).toBeGreaterThan(0.6 / RARE);
  expect(n / all).toBeLessThan(1.5 / RARE);
});
