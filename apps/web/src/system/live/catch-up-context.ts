import { createContext } from 'react';
import type { OperationName } from '../types.ts';
import type { LateOperations } from './create-live-feed.ts';

export interface CatchUp {
  // the operations whose reads may still show an old state since the page came back to the screen
  readonly late: LateOperations;

  // counts a button that acts on what the operation reads, until the returned function runs
  readonly addWait: (operation: OperationName) => () => void;

  // whether a button on the page waits now, or the page has not begun to read again
  readonly isWaiting: boolean;
}

export const CatchUpContext = createContext<CatchUp>({
  late: [],
  addWait: () => () => {},
  isWaiting: false,
});
