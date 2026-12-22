import type { RefObject } from 'react';
import { useLayoutEffect, useRef } from 'react';

// Keeps a card as tall as it last was while free to grow, so the cards below it stay where the user
// is about to press. A longer text, such as the reason an action failed, scrolls inside the card.
export function useHeldHeight(cardRef: RefObject<HTMLElement | null>, isHeld: boolean): void {
  const freeHeight = useRef(0);

  useLayoutEffect(() => {
    const card = cardRef.current;

    if (card === null) {
      return () => {};
    }

    // The browser measures nothing in a tab it has not drawn yet, and a height of 0 would hide it all.
    if (isHeld && freeHeight.current === 0) {
      return () => {};
    }

    if (isHeld) {
      card.style.height = `${freeHeight.current}px`;
      card.style.overflowY = 'auto';

      return () => {
        card.style.height = '';
        card.style.overflowY = '';
      };
    }

    const observer = new ResizeObserver(() => {
      freeHeight.current = card.getBoundingClientRect().height;
    });

    observer.observe(card);

    return () => {
      observer.disconnect();
    };
  }, [cardRef, isHeld]);
}
