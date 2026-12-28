import { createContext } from 'react';

export interface PopupThreads {
  // the threads that the page shows now
  readonly shownIDs: readonly string[];

  // the questions that the page names as its own, where no thread ID says so
  readonly shownQuestionIDs: readonly string[];

  // Counts a thread as shown until the returned function runs.
  readonly show: (threadID: string) => () => void;

  // Counts questions as the page's own until the returned function runs.
  readonly showQuestions: (questionIDs: readonly string[]) => () => void;
}

export const PopupThreadsContext = createContext<PopupThreads>({
  shownIDs: [],
  shownQuestionIDs: [],
  show: () => () => {},
  showQuestions: () => () => {},
});
