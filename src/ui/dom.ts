/** Everything shown can come from another player's browser, so always escape text and coerce numbers. */
export const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? +n.toFixed(3) : 0; };

/** Settings that stay on this device. */
export const recall = (k: string) => { try { return localStorage.getItem(`wargame.${k}`); } catch { return null; } };
export const keep = (k: string, v: string) => { try { localStorage.setItem(`wargame.${k}`, v); } catch { /* Not remembered, which is fine. */ } };

/** Replaces HTML but keeps keyboard focus on the equivalent button. */
export function render(el: Element, html: string) {
  const f = document.activeElement as HTMLElement | null;
  const key = f && el.contains(f) ? [f.dataset.act, f.dataset.id] : null;
  el.innerHTML = html;
  if (key?.[0]) {
    [...el.querySelectorAll<HTMLElement>('[data-act]')]
      .find(e => e.dataset.act === key[0] && e.dataset.id === key[1])?.focus({ preventScroll: true });
  }
}
