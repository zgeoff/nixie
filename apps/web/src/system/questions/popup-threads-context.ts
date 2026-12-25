import { createContext } from 'react';

export interface PopupThreads {
  // the threads that the page shows now
  readonly shownIDs: readonly string[];

  // Counts a thread as shown until the returned function runs.
  readonly show: (threadID: string) => () => void;
}

export const PopupThreadsContext = createContext<PopupThreads>({
  shownIDs: [],
  show: () => () => {},
});
