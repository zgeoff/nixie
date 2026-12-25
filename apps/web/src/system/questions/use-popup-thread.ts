import { use, useEffect } from 'react';
import { PopupThreadsContext } from './popup-threads-context.ts';

// Pops up the cards that came from a thread while the page that calls this shows it.
export function usePopupThread(threadID: string): void {
  const threads = use(PopupThreadsContext);
  const show = threads.show;

  useEffect(() => show(threadID), [show, threadID]);
}
