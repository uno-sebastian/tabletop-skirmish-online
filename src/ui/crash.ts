import type { GameState } from '../engine/types';

/**
 * What went wrong, for whoever has to fix it. The site has no server, so reports stay in this browser until the player copies
 * or saves one. Each holds the error, the last things that happened before it, and the game as it was.
 */

const KEY = 'wargame.crashes.v1';
/** How many reports are kept, how many things before the error, and how long each may be. */
const KEEP = 5, TRAIL = 60, LONG = 300;

export interface Report {
  /** ISO times: of the error, and of the last time the same one came. */
  at: string; last: string; times: number;
  /** Which build of the site this was, and the page and browser it ran in. */
  build: string; where: string; browser: string;
  error: string; stack: string;
  trail: string[];
  /** The mode, whose browser this is, and what was on screen. */
  game: { mode: string; me: number | null; notice: string; state: GameState | null } | null;
}
type Game = NonNullable<Report['game']>;

const trail: string[] = [];
let game: (() => Game) | null = null, tell: ((r: Report) => void) | null = null, busy = false, latest = { message: '', t: -Infinity };
const start = performance.now();
/** The errors that the player has been told about since the page opened. Saved reports don't count: after a reload they need to hear it again. */
const told = new Set<string>();

const text = (v: unknown): string => {
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (typeof v === 'string') return v;
  try { return JSON.stringify(v) ?? String(v); } catch { return String(v); }
};

/** Remembers that something happened, in case there is an error soon. */
export function crumb(what: string, ...more: unknown[]) {
  trail.push(`${((performance.now() - start) / 1000).toFixed(1)}s ${[what, ...more.map(text)].join(' ')}`.slice(0, LONG));
  if (trail.length > TRAIL) trail.shift();
}
/** Says how to find the game on screen, or that there is none. */
export const watchGame = (f: (() => Game) | null) => { game = f; };

/** Not the game's own errors: a harmless browser notice, and extensions the player has installed. */
export const foreign = (message: string, source: string) => /ResizeObserver loop/.test(message) || /^(chrome|moz|safari-web|safari)-extension:/.test(source) || (message === 'Script error.' && !source);

/** Reports kept in this browser, newest first. Anything odd is left out. */
export function reports(): Report[] {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(l) ? l.filter(r => r && typeof r === 'object' && typeof r.error === 'string' && typeof r.at === 'string').slice(0, KEEP) : [];
  } catch { return []; }
}
function store(list: Report[]) {
  // A full storage has room for fewer, or for one without the game.
  for (const l of [list, list.slice(0, 1), list.slice(0, 1).map(r => ({ ...r, game: null }))]) try { localStorage.setItem(KEY, JSON.stringify(l)); return; } catch { /* Try a shorter one. */ }
}
export const forget = () => { told.clear(); try { localStorage.removeItem(KEY); } catch { /* Nothing was kept either. */ } };

/** Writes a report about this error. With `quiet`, the player isn't told, because the game has dealt with it. */
export function report(error: unknown, quiet = false): Report | null {
  // An error in here must not lead to another.
  if (busy) return null;
  busy = true;
  try {
    const now = new Date().toISOString(), message = text(error).slice(0, 2000), again = latest.message === message && performance.now() - latest.t < 1000;
    // One that comes back every frame would only slow everything down.
    if (again) return null;
    latest = { message, t: performance.now() };
    const stack = error instanceof Error ? String(error.stack ?? '').slice(0, 6000) : '', list = reports();
    let r = list.find(k => k.error === message && k.stack === stack && k.build === __BUILD__);
    if (r) { r.times = (Number(r.times) || 1) + 1; r.last = now; } else {
      let g: Report['game'] = null;
      try { g = game?.() ?? null; } catch (e) { crumb('The game could not be read', e); }
      r = {
        at: now, last: now, times: 1, build: __BUILD__, where: `${location.pathname} ${innerWidth}x${innerHeight} @${devicePixelRatio}`, browser: navigator.userAgent,
        error: message, stack, trail: [...trail], game: g,
      };
      list.unshift(r);
    }
    store(list.slice(0, KEEP));
    crumb('ERROR', message);
    // Once is enough for an error that comes back every frame.
    const same = `${message}\n${stack}`;
    if (!quiet && !told.has(same)) { told.add(same); tell?.(r); }
    return r;
  } catch { return null; } finally { busy = false; }
}

/** Starts to listen for errors that nothing else has caught. `show` tells the player about one. */
export function watchErrors(show: (r: Report) => void) {
  tell = show;
  addEventListener('error', e => { if (!foreign(e.message, e.filename)) report(e.error ?? `${e.message} (${e.filename}:${e.lineno})`); });
  addEventListener('unhandledrejection', e => { if (!foreign(text(e.reason), '')) report(e.reason); });
  // Doesn't bubble. Canvases that were put away on purpose are no longer on the page, so nothing is heard of them.
  addEventListener('webglcontextlost', () => report('The browser took away the 3D graphics (webglcontextlost)'), true);
  for (const k of ['warn', 'error'] as const) {
    const real = console[k].bind(console);
    console[k] = (...a: unknown[]) => { crumb(`console.${k}`, ...a); real(...a); };
  }
  // For a look from the console: `crashes()`.
  Object.assign(window, { crashes: reports });
  crumb('Page opened', __BUILD__);
}
