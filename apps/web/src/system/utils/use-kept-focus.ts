import type { RefObject } from 'react';
import { useLayoutEffect } from 'react';

interface HeldFocus {
  readonly element: Element;

  // what the element stands in, up to the area, the nearest first
  readonly parts: readonly Element[];

  // the other controls of the area, those after the element before those ahead of it
  readonly controls: readonly HTMLElement[];
}

// A browser drops the focus on the page when the control that has it goes away, and a keyboard then
// starts again at the top. This gives it to the nearest control of the area, or to the page's heading
// when the area holds none or goes too. Call it in a component that stays when the area goes.
export function useKeptFocus(areaRef: RefObject<HTMLElement | null>): void {
  // A layout effect ends as its component leaves the page, so a move to another page moves no focus.
  useLayoutEffect(() => {
    const page = document;
    let held: HeldFocus | null = null;

    const observer = new MutationObserver(() => {
      if (held === null || held.element.isConnected) {
        return;
      }

      const lost = held;

      releaseFocus();

      if (!hasFocus(page) && !canMoveFocus(page, collectNextControls(areaRef.current, lost))) {
        focusHeading(page);
      }
    });

    const releaseFocus = (): void => {
      held = null;

      observer.disconnect();
    };

    const holdFocus = (event: FocusEvent): void => {
      const area = areaRef.current;
      const element = event.target;

      releaseFocus();

      if (area !== null && element instanceof Element && area.contains(element)) {
        held = {
          element,
          parts: collectParts(area, element),
          controls: collectOtherControls(area, element),
        };

        // the whole page, because the area can go with the control
        observer.observe(page, { childList: true, subtree: true });
      }
    };

    // A browser can take the focus off a control just before it goes, so this looks once it has gone.
    const dropFocus = (event: FocusEvent): void => {
      const element = event.target;

      queueMicrotask(() => {
        if (held?.element === element && held.element.isConnected && !hasFocus(page)) {
          releaseFocus();
        }
      });
    };

    page.addEventListener('focusin', holdFocus);
    page.addEventListener('focusout', dropFocus);

    return () => {
      page.removeEventListener('focusin', holdFocus);
      page.removeEventListener('focusout', dropFocus);

      releaseFocus();
    };
  }, [areaRef]);
}

function hasFocus(page: Document): boolean {
  return page.activeElement !== null && page.activeElement !== page.body;
}

// Moves the focus to the first control that takes it. One that is off, hidden or gone doesn't.
function canMoveFocus(page: Document, controls: Iterable<HTMLElement>): boolean {
  for (const control of controls) {
    control.focus({ preventScroll: true });

    if (page.activeElement === control) {
      return true;
    }
  }

  return false;
}

// The controls to try, best first. In each part that stayed, the ones from before come ahead of those
// that took a place since.
function collectNextControls(area: HTMLElement | null, lost: HeldFocus): ReadonlySet<HTMLElement> {
  const next = new Set<HTMLElement>();

  if (area === null) {
    return next;
  }

  const key = lost.element instanceof HTMLElement ? lost.element.dataset['focusKey'] : undefined;

  if (key !== undefined) {
    for (const control of area.querySelectorAll<HTMLElement>(
      `[data-focus-key="${CSS.escape(key)}"]`,
    )) {
      next.add(control);
    }
  }

  for (const part of [...lost.parts.filter((one) => area.contains(one)), area]) {
    const before = lost.controls.filter((control) => part.contains(control));

    for (const control of [...before, ...collectControls(part)]) {
      next.add(control);
    }
  }

  return next;
}

function collectControls(part: Element): readonly HTMLElement[] {
  return [
    ...part.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, summary, textarea, [tabindex="0"]',
    ),
  ];
}

function focusHeading(page: Document): void {
  const heading = page.querySelector('h1');

  if (heading !== null) {
    heading.tabIndex = -1;

    heading.focus({ preventScroll: true });
  }
}

function collectParts(area: HTMLElement, element: Element): readonly Element[] {
  const parts = [];
  let part = element.parentElement;

  while (part !== null && area.contains(part)) {
    parts.push(part);

    part = part.parentElement;
  }

  return parts;
}

function collectOtherControls(area: HTMLElement, element: Element): readonly HTMLElement[] {
  const all = collectControls(area);
  const index = element instanceof HTMLElement ? all.indexOf(element) : -1;

  return [...all.slice(index + 1), ...all.slice(0, Math.max(index, 0)).toReversed()];
}
