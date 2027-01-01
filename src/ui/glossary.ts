import data from '../data/glossary.json';
import { ALIASES, AURAS, RULES, auraText } from '../engine/rules';

/**
 * Info boxes for game words. The words live in `src/data/glossary.json`, and special rules come from `RULES`.
 * `watchGlossary` marks them wherever they appear on the page, so screens only have to print their text.
 */
export interface Entry { term: string; text: string; also: string[]; exact: boolean }
/** Boxes that can be open on top of each other. */
export const MOST = 5;
const OPEN_AFTER = 160, CLOSE_AFTER = 320, LONG_PRESS = 450;

interface Raw { term: string; text?: string; also?: string[]; exact?: boolean }
export const ENTRIES: Map<string, Entry> = (() => {
  const out = new Map<string, Entry>();
  for (const [term, r] of Object.entries(RULES)) out.set(term, { term, text: r.text, also: [], exact: true });
  for (const [term, same] of Object.entries(ALIASES)) out.set(term, { term, text: `Another name for ${same}.`, also: [], exact: true });
  for (const n of Object.keys(AURAS)) out.set(`${n} Aura`, { term: `${n} Aura`, text: auraText(n), also: [], exact: true });
  // Without a text, an entry only adds spellings to a special rule.
  for (const e of data.entries as Raw[]) out.set(e.term, { term: e.term, text: e.text ?? out.get(e.term)?.text ?? '', also: e.also ?? [], exact: e.exact ?? (!e.text && out.has(e.term)) });
  return out;
})();

/** Spelling to term: as written, and for entries that ignore capitals also in lower case. */
const EXACT = new Map<string, string>(), LOOSE = new Map<string, string>();
for (const e of ENTRIES.values()) for (const w of [e.term, ...e.also]) (e.exact ? EXACT : LOOSE).set(e.exact ? w : w.toLowerCase(), e.term);
const PATTERN = new RegExp(`(?<![\\w-])(${[...new Set([...EXACT.keys(), ...LOOSE.keys()])].sort((a, b) => b.length - a.length).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?:\\(\\+?(?:\\d+|X)\\))?(?![\\w-])`, 'gi');

export interface Found { at: number; text: string; term: string }
/** The game words in a text. Each is reported once, except the ones in `skip`. */
export function findTerms(text: string, skip: Set<string> = new Set()): Found[] {
  const out: Found[] = [], seen = new Set(skip);
  for (const m of text.matchAll(PATTERN)) {
    const term = EXACT.get(m[1]) ?? LOOSE.get(m[1].toLowerCase());
    if (!term || seen.has(term)) continue;
    seen.add(term);
    out.push({ at: m.index, text: m[0], term });
  }
  return out;
}

/** What a box says. A rule with a number, such as AP(2), has that number filled in. */
export function explain(term: string, shown = term): { title: string; text: string } | null {
  const e = ENTRIES.get(term), n = /\(\+?(\d+)\)$/.exec(shown)?.[1];
  if (!e) return null;
  return n && RULES[term]?.x ? { title: `${term}(${n})`, text: e.text.replace(/\bX\b/g, n) } : { title: RULES[term]?.x ? `${term}(X)` : e.term, text: e.text };
}

// ---- Marking words on the page ----

/** Names people gave to things, places that can't be pointed at, and form fields. */
const PLAIN = 'input, textarea, select, script, style, h1, .term, .unit, [data-plain], .title, .banner, .tags, .tip, .side, .corner, .names, .card h3, .team summary, .tally, .editor legend';
const BLOCK = 'p, li, td, th, dt, dd, button, summary, label, h2, h3, h4, div, section';
/** Clicking these does something else, so words in them open by hovering or a long press. */
const BUSY = 'button, summary, a, label';

function mark(root: Node, skip?: Set<string>) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), list: Text[] = [];
  for (let n = root.nodeType === Node.TEXT_NODE ? root : walk.nextNode(); n; n = root === n ? null : walk.nextNode()) list.push(n as Text);
  for (const t of list) {
    const el = t.parentElement;
    // Boxes mark their own text, because they leave words out.
    if (!el || t.data.length < 2 || el.closest(PLAIN) || (!skip && el.closest('.gloss'))) continue;
    const block = el.closest(BLOCK) ?? el, seen = new Set(skip);
    block.querySelectorAll<HTMLElement>('.term').forEach(x => seen.add(x.dataset.term!));
    const found = findTerms(t.data, seen);
    if (!found.length) continue;
    const parts = document.createDocumentFragment(), busy = !!el.closest(BUSY);
    let at = 0;
    for (const f of found) {
      const s = document.createElement('span');
      s.className = 'term';
      s.dataset.term = f.term;
      s.textContent = f.text;
      if (!busy) {
        s.setAttribute('role', 'button');
        s.setAttribute('aria-label', `Explain ${f.text}`);
        // The log is long, so stepping through it with Tab would take forever.
        s.tabIndex = el.closest('.feed') ? -1 : 0;
      }
      parts.append(t.data.slice(at, f.at), s);
      at = f.at + f.text.length;
    }
    parts.append(t.data.slice(at));
    t.replaceWith(parts);
  }
}

// ---- Boxes ----

interface Box { el: HTMLElement; from: HTMLElement | null; term: string; pinned: boolean }
let stack: Box[] = [];
let timer = 0;

const closeTo = (n: number) => { for (const b of stack.splice(n)) b.el.remove(); };
export const closeGlossary = () => { clearTimeout(timer); closeTo(0); };
/** A box is open for a word in this part of the page. */
export const explaining = (el: Element) => stack.some(b => b.from && b.el.isConnected && el.contains(b.from));
/** Closes boxes that only opened because the pointer was there. */
const drop = (n: number) => { while (stack.length > n && !stack[stack.length - 1].pinned) closeTo(stack.length - 1); };
const boxOf = (t: Element | null) => stack.findIndex(b => t && b.el.contains(t));

function put(term: string, shown: string, at: { left: number; right: number; top: number; bottom: number }, home: Element, from: HTMLElement | null, pinned: boolean) {
  const e = explain(term, shown);
  if (!e || stack.length >= MOST) return;
  const el = document.createElement('div'), head = document.createElement('header'), b = document.createElement('b'), x = document.createElement('button'), p = document.createElement('p');
  el.className = 'gloss';
  el.setAttribute('role', 'note');
  b.textContent = e.title;
  b.dataset.plain = '';
  x.textContent = '×';
  x.className = 'quiet';
  x.setAttribute('aria-label', `Close ${e.title}`);
  p.textContent = e.text;
  if (pinned) p.setAttribute('role', 'status');
  head.append(b, x);
  el.append(head, p);
  stack.push({ el, from, term, pinned });
  // The last box explains nothing further, and no box leads back to one below it.
  if (stack.length < MOST) mark(p, new Set(stack.map(s => s.term))); else p.dataset.plain = '';
  home.append(el);
  // Below a word there is usually something to click, where a player makes their choices.
  const w = el.offsetWidth, h = el.offsetHeight, edge = 8, below = from?.closest('.dock') && at.top - h - 6 >= edge ? Infinity : at.bottom + 6;
  el.style.left = `${Math.max(edge, Math.min(innerWidth - w - edge, at.left - 12))}px`;
  el.style.top = `${Math.max(edge, below + h <= innerHeight - edge ? below : at.top - h - 6)}px`;
}

function open(t: HTMLElement, pinned: boolean) {
  stack = stack.filter(b => b.el.isConnected);
  const old = stack.findIndex(b => b.from === t);
  if (old >= 0) {
    if (pinned) for (const b of stack.slice(0, old + 1)) b.pinned = true;
    return;
  }
  const depth = boxOf(t) + 1;
  // Passing over another word doesn't close what was opened on purpose.
  if (!pinned && stack.slice(depth).some(b => b.pinned)) return;
  closeTo(depth);
  if (pinned) for (const b of stack) b.pinned = true;
  put(t.dataset.term!, t.textContent!, t.getBoundingClientRect(), t.closest('dialog') ?? document.body, t, pinned);
}
/** Opens a box for something that isn't text, such as terrain on the table. */
export function openAt(term: string, x: number, y: number) {
  closeGlossary();
  put(term, term, { left: x, right: x, top: y - 8, bottom: y + 8 }, document.body, null, true);
}

/** Starts marking game words in everything the page shows, now and later. Call once. */
export function watchGlossary() {
  const seen = new MutationObserver(list => {
    for (const m of list) for (const n of m.addedNodes) if (n.isConnected && (n instanceof Element || n instanceof Text)) mark(n);
    // Our own changes are already done.
    seen.takeRecords();
  });
  seen.observe(document.body, { subtree: true, childList: true });
  mark(document.body);

  const over = (e: Event) => (e.target instanceof Element ? e.target : null), wordOf = (t: Element | null) => t?.closest<HTMLElement>('.term') ?? null;
  let clicked = { x: -99, y: -99 };
  addEventListener('pointerdown', e => { clicked = { x: e.clientX, y: e.clientY }; }, true);
  addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    // A click can put a new word under a pointer that hasn't moved. Nobody asked about that one.
    const still = Math.hypot(e.clientX - clicked.x, e.clientY - clicked.y) < 3;
    const t = over(e), w = wordOf(t);
    clearTimeout(timer);
    const keep = Math.max(boxOf(t), stack.findIndex(b => w && b.from === w)) + 1;
    if (w && !still && !stack.some(b => b.from === w)) timer = window.setTimeout(() => { if (w.isConnected) open(w, false); }, OPEN_AFTER);
    else if (stack.length > keep) timer = window.setTimeout(() => drop(keep), CLOSE_AFTER);
  });

  let press: { x: number; y: number; timer: number } | null = null, swallow = false;
  const release = () => { if (press) clearTimeout(press.timer); press = null; };
  addEventListener('pointerdown', e => {
    const t = over(e), w = wordOf(t);
    swallow = false;
    release();
    if (e.pointerType !== 'mouse' && w && w.closest(BUSY)) press = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => { swallow = true; open(w, true); }, LONG_PRESS) };
    if (!stack.length || w || boxOf(t) >= 0) return;
    const pinned = stack.some(b => b.pinned);
    closeGlossary();
    // A tap that puts a box away shouldn't also move a unit.
    if (pinned && t?.closest('.table')) e.stopPropagation();
  }, true);
  addEventListener('pointermove', e => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) release(); }, true);
  addEventListener('pointerup', release, true);
  addEventListener('pointercancel', release, true);
  addEventListener('contextmenu', e => { if (wordOf(over(e))?.closest(BUSY) && (press || swallow)) e.preventDefault(); }, true);
  addEventListener('click', e => {
    const t = over(e), w = wordOf(t), i = boxOf(t);
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (swallow) { swallow = false; return stop(); }
    if (w && !w.closest(BUSY)) {
      stop();
      const k = stack.findIndex(b => b.from === w);
      clearTimeout(timer);
      if (k >= 0 && stack[k].pinned) closeTo(k); else open(w, true);
    } else if (i >= 0) { stop(); if (t!.closest('button')) closeTo(i); }
  }, true);
  addEventListener('keydown', e => {
    const w = wordOf(over(e));
    if (e.key === 'Escape' && stack.length) {
      e.preventDefault(); e.stopImmediatePropagation();
      const from = stack[stack.length - 1].from;
      closeTo(stack.length - 1);
      if (from?.isConnected) from.focus();
    } else if ((e.key === 'Enter' || e.key === ' ') && w?.getAttribute('role') === 'button') { e.preventDefault(); e.stopImmediatePropagation(); open(w, true); }
  }, true);
  addEventListener('resize', closeGlossary);
  addEventListener('scroll', closeGlossary);
}
