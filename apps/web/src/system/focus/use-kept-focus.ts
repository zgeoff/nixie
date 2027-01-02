import type { FocusEvent, RefObject } from 'react';
import { useLayoutEffect, useRef } from 'react';

export interface KeptFocus {
  readonly ref: RefObject<HTMLDivElement | null>;
  readonly onFocus: () => void;
  readonly onBlur: (event: FocusEvent) => void;
}

// For a part whose buttons go away when you press them, such as the call, whose Hang up goes once the
// call ends. The focus moves to the part's next button, or to the page's heading once the part goes.
// Call it in a component that stays, and spread the result on the part.
export function useKeptFocus(): KeptFocus {
  const ref = useRef<HTMLDivElement>(null);
  const hasFocus = useRef(false);

  // on every render, because any of them can take the button away
  useLayoutEffect(() => {
    if (!hasFocus.current || document.activeElement !== document.body) {
      return;
    }

    const part = ref.current;

    hasFocus.current = part !== null;

    if (part === null) {
      focusHeading();
    } else {
      part
        .querySelector<HTMLButtonElement>('button:not(:disabled)')
        ?.focus({ preventScroll: true });
    }
  });

  return {
    ref,
    onFocus: () => {
      hasFocus.current = true;
    },
    onBlur: (event) => {
      // a button that turns off loses the focus with no move of yours
      if (!event.target.matches(':disabled')) {
        hasFocus.current = false;
      }
    },
  };
}

function focusHeading(): void {
  const heading = document.querySelector('h1');

  if (heading !== null) {
    heading.tabIndex = -1;

    heading.focus({ preventScroll: true });
  }
}
