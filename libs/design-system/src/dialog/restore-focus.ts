import type { FocusTarget } from './types.ts';

// Gives the focus back to what opened a dialog. When that is gone, or can't take it, the focus goes
// to the given element, or to the heading of the page or of the dialog below. It moves on again when
// what took it leaves the page, such as the row of a thing you just removed.
export function restoreFocus(opener: Element | null, returnFocusTo: FocusTarget | undefined): void {
  focusIfPresent(opener);

  // React may still be taking the opener off the page, or turning it on again.
  queueMicrotask(() => {
    if (hasFocus() && document.activeElement !== opener) {
      return;
    }

    giveFocus(opener, returnFocusTo);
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

function giveFocus(opener: Element | null, returnFocusTo: FocusTarget | undefined): void {
  focusIfPresent(opener);

  if (!hasFocus()) {
    focusIfPresent(returnFocusTo?.current ?? findHeading(opener));
  }

  const held = document.activeElement;

  if (held !== null && hasFocus()) {
    watchRemoval(held, () => {
      giveFocus(opener, returnFocusTo);
    });
  }
}

// A dialog that opened by itself has no opener, so nothing on the page takes the focus. Over another
// dialog, what opened it lost the focus when it turned off, so the one below takes it.
function findHeading(opener: Element | null): Element | null {
  const below = [...document.querySelectorAll('dialog[open]')].at(-1);

  if (below !== undefined) {
    return below.querySelector('h2');
  }

  return opener === document.body ? null : document.querySelector('h1');
}

// Calls back once the element is off the page and took the focus with it. It stops as soon as you put
// the focus elsewhere or press anywhere.
function watchRemoval(held: Element, onLost: () => void): void {
  const ending = new AbortController();

  const observer = new MutationObserver(() => {
    if (!held.isConnected) {
      ending.abort();

      if (!hasFocus()) {
        onLost();
      }
    }
  });

  const end = () => {
    ending.abort();
  };

  ending.signal.addEventListener('abort', () => {
    observer.disconnect();
  });

  document.addEventListener('focusin', end, { signal: ending.signal });
  document.addEventListener('pointerdown', end, { capture: true, signal: ending.signal });
  observer.observe(document, { childList: true, subtree: true });
}
