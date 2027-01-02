import type { RefObject } from 'react';
import { useLayoutEffect } from 'react';

// what stays free under the panel, which holds its shadow
const gapPx = 12;

// Measures the room from the top of a panel that a bar opened to the end of its page, which ends above
// the menu of a phone. The notices over the page and the lines of the bar change it.
export function usePanelRoom(panelRef: RefObject<HTMLElement | null>, isOpen: boolean): void {
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const page = panel?.closest('main') ?? null;

    if (!isOpen || panel === null || page === null) {
      return () => {};
    }

    const updateRoom = (): void => {
      const room = page.getBoundingClientRect().bottom - panel.getBoundingClientRect().top - gapPx;

      panel.style.setProperty('--panel-room', `${String(Math.floor(room))}px`);
    };

    const observer = new ResizeObserver(updateRoom);

    updateRoom();

    observer.observe(page);

    if (panel.offsetParent !== null) {
      observer.observe(panel.offsetParent);
    }

    return () => {
      observer.disconnect();
    };
  }, [isOpen, panelRef]);
}
