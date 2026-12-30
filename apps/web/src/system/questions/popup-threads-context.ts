import { createContext } from 'react';
import type { InboxID } from '../types.ts';

export interface PopupThreads {
  // the threads that the page shows now
  readonly shownIDs: readonly string[];

  // Counts a thread as shown until the returned function runs.
  readonly show: (threadID: InboxID) => () => void;
}

export const PopupThreadsContext = createContext<PopupThreads>({
  shownIDs: [],
  show: () => () => {},
});
