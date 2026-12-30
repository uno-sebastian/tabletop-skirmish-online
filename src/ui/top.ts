/**
 * Things that lie on top of whatever is on screen, dialogs too, and can always be clicked. An open dialog blocks everything
 * outside it, even what is drawn above it, so they move into the dialog for as long as it is open.
 */

/** Each with the place it belongs when no dialog is open. */
const tops = new Map<HTMLElement, Element>();

/** Shows this on top of everything, now and when dialogs come and go. */
export function onTop(el: HTMLElement, home: Element) {
  if (!el.isConnected) home.append(el);
  tops.set(el, home);
  settle();
  el.popover = 'manual';
  // Whatever came last lies highest.
  el.hidePopover?.();
  el.showPopover?.();
}

/** Moves them to where they can be clicked. Dialogs in `leaving` are about to be taken off the page. */
export function settle(leaving?: Element) {
  const dialog = [...document.querySelectorAll('dialog[open]')].filter(d => !leaving?.contains(d)).at(-1);
  for (const [el, home] of tops) {
    // Its page is gone.
    if (!el.isConnected) { tops.delete(el); continue; }
    const to = dialog ?? home;
    if (el.parentElement === to) continue;
    const shown = el.matches(':popover-open');
    to.append(el);
    if (shown) el.showPopover();
  }
}
/** Takes one away for good. */
export function offTop(el: HTMLElement) { tops.delete(el); el.remove(); }

/** Opens a dialog that is already on the page. `closed` runs after it has closed, by a button or by Escape. */
export function openDialog(d: HTMLDialogElement, closed: () => void) {
  d.addEventListener('close', () => { settle(); closed(); });
  d.showModal();
  settle();
}
