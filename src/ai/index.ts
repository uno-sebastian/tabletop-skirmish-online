import type { AI } from './shared';
import { official } from './official';
import { aggressive, cautious, easy } from './levels';
import { tactical } from './tactical';

/** Every opponent players and the simulator can pick. The first is the default. */
export const AIS: AI[] = [official, tactical(), easy, cautious, aggressive];
export const findAI = (id: string): AI => AIS.find(a => a.id === id) ?? AIS[0];
export type { AI };

/** The same opponents as the player picks from them, easiest first. */
export const MENU: AI[] = [easy, official, cautious, aggressive, AIS[1]];
