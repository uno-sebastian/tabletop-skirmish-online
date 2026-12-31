import { tactical } from './tactical';

/** Opponents made from Tactical. `npm run sim` shows how strong each is, see `docs/ai-roadmap.md`. */

export const easy = tactical({ slips: 1 }, {
  id: 'easy', name: 'Easy',
  blurb: 'Deploys, moves and shoots without a plan. For a first game.',
});

export const cautious = tactical({ weights: { fear: 0.6, cover: 9, chargeTaken: 1.3, chargeDealt: 1.1 } }, {
  id: 'cautious', name: 'Cautious',
  blurb: 'Keeps to cover, stays out of reach and only charges when it is safe.',
});

export const aggressive = tactical({ weights: { fear: 0.05, cover: 1, chargeTaken: 0.4, chargeDealt: 1.6 } }, {
  id: 'aggressive', name: 'Aggressive',
  blurb: 'Comes straight at you, and charges even when it will hurt.',
});
