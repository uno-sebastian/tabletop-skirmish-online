/**
 * Works out where the walls of each ruin in `src/models/terrain` stand and writes them to `src/engine/walls.ts`.
 * Run it after changing a model: `npm run walls`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { RUINS } from '../src/engine/terrain';
import { SITES } from '../src/engine/sites';
import { trace } from './trace';

// Those of the cities have their walls in `src/engine/sites.ts`.
const files = Object.keys(RUINS).filter(f => !Object.hasOwn(SITES, f)), out = files.map(f => `  '${f}': [${trace(readFileSync(`src/models/terrain/${f}.obj`, 'utf8')).map(r => `[${r.join(', ')}]`).join(', ')}],`);
writeFileSync('src/engine/walls.ts', `/**
 * Made by \`npm run walls\` from the models, so don't edit it by hand. The walls of each ruin, before turning and mirroring:
 * centre x, y and half-sizes, in inches from the middle of the ruin.
 */
export const WALLS: Record<string, [number, number, number, number][]> = {
${out.join('\n')}
};
`);
console.log(out.map((l, i) => `${files[i]}: ${l.split('[').length - 2} walls`).join('\n'));
