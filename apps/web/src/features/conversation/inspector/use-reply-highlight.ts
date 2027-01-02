import type { RefObject } from 'react';
import { useLayoutEffect } from 'react';
import { toMessageAnchor } from '../to-message-anchor.ts';

export function useReplyHighlight(
  ref: RefObject<HTMLDialogElement | null>,
  messageID: string,
): void {
  useLayoutEffect(() => {
    const element = ref.current;

    const target = element?.parentElement?.querySelector(
      `#${CSS.escape(toMessageAnchor(messageID))}`,
    );

    const list = target?.closest('ol');
    const container = list?.parentElement;

    if (!element || !target || !list || !container) {
      return () => {};
    }

    const highlight = (): void => {
      const box = target.getBoundingClientRect();
      const view = container.getBoundingClientRect();
      const left = box.left - 6;
      const right = box.right + 6;
      const top = Math.max(box.top - 6, view.top);
      const bottom = Math.min(box.bottom + 6, view.bottom);

      if (top >= bottom) {
        element.style.removeProperty('--dialog-cutout');

        return;
      }

      element.style.setProperty(
        '--dialog-cutout',
        `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${left}px ${top}px,${right}px ${top}px,${right}px ${bottom}px,${left}px ${bottom}px,${left}px ${top}px)`,
      );
    };

    const observer = new ResizeObserver(highlight);

    // A short, bottom-aligned list can shift a reply without changing either box's size.
    const updates = new MutationObserver(highlight);

    updates.observe(list, { childList: true, subtree: true, characterData: true });
    observer.observe(container);
    observer.observe(target);
    container.addEventListener('scroll', highlight);

    highlight();

    return () => {
      observer.disconnect();
      updates.disconnect();
      container.removeEventListener('scroll', highlight);
      element.style.removeProperty('--dialog-cutout');
    };
  }, [ref, messageID]);
}
