/**
 * What each map looks like, so that everything on it belongs together. `stone` colours all masonry (white leaves it as it is), and `coat` is what
 * lies on everything that faces up, with how much of it. Only for show: another player may have sent the map, so look it up with `lookOf`.
 */
export interface Look {
  stone: string;
  coat?: [color: string, much: number];
  /** Of the houses on the terraces, from the lowest to the highest. */ houses?: [string, string, string];
  /** Of natural rock. */ rock?: string;
  banner?: string;
  /** Of the flowers on shrubs. */ bloom?: string;
  ground?: Ground;
}
export interface Ground {
  /** The soil, and the slabs on it: how large they are in inches, and how many are still there, up to 1. */ soil: string; slab: string; size: number; left: number;
  road?: { kind: 'cobbles' | 'dirt' | 'ice' | 'asphalt' | 'gravel'; wide: number };
  /** Glowing cracks. */ embers?: boolean;
}
const BRICK = '#c98468';
const LOOKS: Record<string, Look> = {
  'city-1': { stone: '#fff6e4', banner: '#7c2b25', ground: { soil: '#77705f', slab: '#8d8676', size: 1.5, left: 1, road: { kind: 'cobbles', wide: 3.4 } } },
  'city-2': { stone: '#d0d2c0', coat: ['#5f7044', 0.42], banner: '#5b3d66', ground: { soil: '#4d5638', slab: '#6f7562', size: 1.5, left: 0.38, road: { kind: 'dirt', wide: 3 } } },
  'city-3': { stone: '#c4d2e4', coat: ['#e8eff8', 0.92], banner: '#2f4f7d', ground: { soil: '#cfd8e2', slab: '#a9b4c2', size: 1.5, left: 0.16, road: { kind: 'ice', wide: 3.4 } } },
  'city-4': { stone: '#c6cbd0', banner: '#b08a2c', ground: { soil: '#4c4f54', slab: '#6b6e72', size: 3, left: 1, road: { kind: 'asphalt', wide: 3.8 } } },
  'city-5': { stone: '#f0cf9c', coat: ['#7f8f4c', 0.18], banner: '#5f7a3a', bloom: '#d9607e', ground: { soil: '#5f7240', slab: '#a39a7c', size: 1.5, left: 0.1, road: { kind: 'gravel', wide: 3 } } },
  'city-6': { stone: '#a39697', coat: ['#3a3335', 0.3], rock: '#6a5c5c', banner: '#8c2f16', ground: { soil: '#2c2828', slab: '#423c3d', size: 1.5, left: 0.85, embers: true } },
  terraces: { stone: BRICK, houses: ['#a8705a', '#b06a4e', '#a3593f'], bloom: '#e0b04c' },
  quarter: { stone: '#dfe3c6', coat: ['#66763f', 0.25] },
  ridge: { stone: '#d3d6cc', coat: ['#5f6f48', 0.25] },
  // Concrete, like the towers.
  random: { stone: '#c4d4e6' },
};
const PLAIN: Look = { stone: '#ffffff' };
export const lookOf = (map: string): Look => (Object.hasOwn(LOOKS, map) ? LOOKS[map] : PLAIN);
