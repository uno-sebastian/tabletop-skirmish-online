import type { AI } from './shared';
import { official } from './official';
import { tactical } from './tactical';

/** Every opponent players and the simulator can pick. The first is the default. */
export const AIS: AI[] = [official, tactical()];
export const findAI = (id: string): AI => AIS.find(a => a.id === id) ?? AIS[0];
export type { AI };
