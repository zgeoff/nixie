import { createContext } from 'react';

interface ForgottenItems {
  readonly itemIDs: ReadonlySet<string>;
  readonly onForgotten: (itemIDs: readonly string[]) => void;
}

// Every list on this page drops the same items while its next read waits.
export const ForgottenItemsContext = createContext<ForgottenItems>({
  itemIDs: new Set(),
  onForgotten: () => {},
});
