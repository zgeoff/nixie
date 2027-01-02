import type { FocusTarget } from './types.ts';

// Gives the focus back to what opened a dialog. When that is gone, or can't take it, the focus goes
// to the given element, or to the heading of the page or of the dialog below.
export function restoreFocus(opener: Element | null, returnFocusTo: FocusTarget | undefined): void {
  focusIfPresent(opener);

  // React may still be taking the opener off the page, or turning it on again.
  queueMicrotask(() => {
    if (hasFocus()) {
      return;
    }

    focusIfPresent(opener);

    if (hasFocus()) {
      return;
    }

    const target = returnFocusTo?.current ?? null;

    // A dialog that opened by itself has no opener, so nothing else on the page takes the focus.
    focusIfPresent(target ?? (opener === document.body ? null : findHeading()));
  });
}

function focusIfPresent(element: Element | null): void {
  if (element instanceof HTMLElement && element.isConnected && element !== document.body) {
    if (/^H[1-6]$/u.test(element.tagName) && !element.hasAttribute('tabindex')) {
      element.tabIndex = -1;
    }

    element.focus({ preventScroll: true });
  }
}

function hasFocus(): boolean {
  return document.activeElement !== null && document.activeElement !== document.body;
}

function findHeading(): Element | null {
  const below = [...document.querySelectorAll('dialog[open]')].at(-1);

  return below === undefined ? document.querySelector('h1') : below.querySelector('h2');
}
