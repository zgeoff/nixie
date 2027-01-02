import type { RefObject } from 'react';
import { useEffect } from 'react';

interface HeldFocus {
  readonly element: Element;

  // the other controls, the nearest first
  readonly controls: readonly HTMLElement[];
}

// A browser drops the focus on the page when the control that has it goes away, and a keyboard then
// starts again at the top. This gives it to the control with the same data-focus-key, and otherwise
// to the nearest one that stays.
export function useKeptFocus(areaRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const area = areaRef.current;

    if (area === null) {
      return () => {};
    }

    const page = area.ownerDocument;
    let held: HeldFocus | null = null;

    const holdFocus = (event: FocusEvent): void => {
      const element = event.target;

      held =
        element instanceof Element && area.contains(element)
          ? { element, controls: collectNearControls(area, element) }
          : null;
    };

    // A browser can take the focus off a control just before it goes, so this looks once it has gone.
    const dropFocus = (event: FocusEvent): void => {
      const element = event.target;

      queueMicrotask(() => {
        if (held?.element === element && held.element.isConnected && !hasFocus(page)) {
          held = null;
        }
      });
    };

    const observer = new MutationObserver(() => {
      if (held === null || held.element.isConnected) {
        return;
      }

      const lost = held;

      held = null;

      if (!hasFocus(page)) {
        moveFocus(page, [...collectSuccessors(area, lost.element), ...lost.controls]);
      }
    });

    page.addEventListener('focusin', holdFocus);
    page.addEventListener('focusout', dropFocus);
    observer.observe(area, { childList: true, subtree: true });

    return () => {
      page.removeEventListener('focusin', holdFocus);
      page.removeEventListener('focusout', dropFocus);
      observer.disconnect();
    };
  }, [areaRef]);
}

const controlSelector = 'a[href], button, input, select, summary, textarea, [tabindex="0"]';

// The controls that share the smallest part of the page with the element come first, and in each part
// those after it come before those ahead of it.
function collectNearControls(area: HTMLElement, element: Element): readonly HTMLElement[] {
  const all = [...area.querySelectorAll<HTMLElement>(controlSelector)];
  const index = element instanceof HTMLElement ? all.indexOf(element) : -1;
  const sorted = [...all.slice(index + 1), ...all.slice(0, Math.max(index, 0)).toReversed()];

  const near = new Set<HTMLElement>();

  let part = element.parentElement;

  while (part !== null && area.contains(part)) {
    for (const control of sorted) {
      if (part.contains(control)) {
        near.add(control);
      }
    }

    part = part.parentElement;
  }

  return [...near];
}

function hasFocus(page: Document): boolean {
  return page.activeElement !== null && page.activeElement !== page.body;
}

// A control that is off, hidden or gone doesn't take the focus, so the next one is tried.
function moveFocus(page: Document, controls: readonly HTMLElement[]): void {
  for (const control of controls) {
    control.focus({ preventScroll: true });

    if (page.activeElement === control) {
      return;
    }
  }
}

function collectSuccessors(area: HTMLElement, element: Element): readonly HTMLElement[] {
  const key = element instanceof HTMLElement ? element.dataset['focusKey'] : undefined;

  return key === undefined
    ? []
    : [...area.querySelectorAll<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`)];
}
