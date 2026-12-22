import type { RefObject } from 'react';
import { useLayoutEffect, useRef } from 'react';

// Keeps a card as tall as it last was while open once its buttons go, so the cards below it stay
// where the user is about to press.
export function useHeldHeight(cardRef: RefObject<HTMLElement | null>, isOpen: boolean): void {
  const openHeight = useRef(0);

  useLayoutEffect(() => {
    const card = cardRef.current;

    if (card === null) {
      return () => {};
    }

    if (!isOpen) {
      card.style.minHeight = `${openHeight.current}px`;

      return () => {
        card.style.minHeight = '';
      };
    }

    const observer = new ResizeObserver(() => {
      openHeight.current = card.getBoundingClientRect().height;
    });

    observer.observe(card);

    return () => {
      observer.disconnect();
    };
  }, [cardRef, isOpen]);
}
