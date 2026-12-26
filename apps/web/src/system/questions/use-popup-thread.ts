import { use, useEffect } from 'react';
import { PopupThreadsContext } from './popup-threads-context.ts';

// Pops up the cards that came from a thread while the page that calls this shows it.
export function usePopupThread(threadID: string | null): void {
  const threads = use(PopupThreadsContext);
  const show = threads.show;

  useEffect(() => (threadID === null ? undefined : show(threadID)), [show, threadID]);
}
