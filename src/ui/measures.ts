import { keep, recall } from './dom';

/**
 * Inches or centimetres, whichever this player prefers. The game always counts in inches. Whatever is written on the page is
 * changed right after it appears and before it is drawn, so nothing else has to know about it.
 */
export type Measures = 'in' | 'cm';
export const measures = (): Measures => (recall('measures') === 'cm' ? 'cm' : 'in');
/** The host's choice, which counts for both players of an online match. */
let hosted: Measures | null = null;
export const inForce = (): Measures => hosted ?? measures();
/** Follows the host for as long as the match lasts. `null` goes back to this player's own choice. */
export function followHost(m: Measures | null) { if (m === hosted) return; hosted = m; applyMeasures(); }
/** Centimetres to an inch, as most tabletop games have it. */
const CM = 2.5;

const LENGTH = /(\d+(?:\.\d+)?)(\/\d+(?:\.\d+)?)?(?:"|[ -]inch(?:es)?\b)/g;
const cm = (v: string) => String(Math.round(+v * CM * 10) / 10);
/** 6" becomes 15 cm. */
export const metric = (text: string) => text.replace(/(\d+)(?= by \d+ inch)/g, (_, v: string) => cm(v))
  .replace(LENGTH, (_, a: string, b?: string) => `${cm(a)}${b ? `/${cm(b.slice(1))}` : ''} cm`);

const ATTRS = ['title', 'aria-label', 'placeholder', 'data-tip'];
/** What was written before it was changed, and what it was changed to. */
const was = new WeakMap<Node, Map<string, [string, string]>>();
/** What players write themselves stays as it is. */
const mine = (n: Node) => !!(n instanceof Element ? n : n.parentElement)?.closest('script, style, textarea, .notes');

function swap(n: Node, key: string, now: string, set: (v: string) => void, on: boolean) {
  const old = was.get(n)?.get(key), text = old && old[1] === now ? old[0] : now, next = on ? metric(text) : text;
  if (next === now) return;
  if (!was.has(n)) was.set(n, new Map());
  was.get(n)!.set(key, [text, next]);
  set(next);
}
function convert(root: Node, on: boolean) {
  const one = (n: Node) => {
    if (n instanceof Text) { if (!mine(n)) swap(n, '', n.data, v => { n.data = v; }, on); }
    else if (n instanceof Element) for (const a of ATTRS) { const v = n.getAttribute(a); if (v !== null && !mine(n)) swap(n, a, v, x => n.setAttribute(a, x), on); }
  };
  one(root);
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (walk.nextNode()) one(walk.currentNode);
}

const watcher = typeof MutationObserver === 'undefined' ? null : new MutationObserver(list => {
  for (const m of list) if (m.type === 'childList') m.addedNodes.forEach(n => { if (n.isConnected) convert(n, true); });
    else if (m.type === 'characterData') { const n = m.target as Text; if (!mine(n)) swap(n, '', n.data, v => { n.data = v; }, true); }
    else { const e = m.target as Element, a = m.attributeName!, v = e.getAttribute(a); if (v !== null && !mine(e)) swap(e, a, v, x => e.setAttribute(a, x), true); }
});
/** Starts to follow the setting. Called once, and whenever it changes. */
export function applyMeasures() {
  const on = inForce() === 'cm';
  watcher?.disconnect();
  convert(document.body, on);
  if (on) watcher?.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
export function setMeasures(m: Measures) { keep('measures', m); applyMeasures(); }
