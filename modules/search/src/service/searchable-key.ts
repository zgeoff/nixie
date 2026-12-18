import type { WiredRead, WiredTx } from '@heynixie/kernel';
import type { OwnerSearch, SearchDeclaration, SearchReadTx, SearchWriteTx } from '../types.ts';

export const SEARCH_SERVICE = 'search';

// Joins a use to the running search. Only this package holds the symbol.
export const searchableKey: unique symbol = Symbol('nixie.search.searchable');

// The using feature's own transactions, as far as search needs them: its derived attachments.
export interface SearchBinding {
  readonly feature: string;
  readonly runPort: <R>(wired: WiredTx, work: (tx: SearchWriteTx) => Promise<R>) => Promise<R>;
  readonly enterRead: (wired: WiredRead) => SearchReadTx;
}

export interface SearchableParts {
  readonly name?: string;
  readonly declarations: readonly SearchDeclaration[];
  readonly attach: (search: OwnerSearch) => void;
  readonly readBinding: () => SearchBinding;
}

export interface Searched {
  readonly [searchableKey]: SearchableParts;
}

export function isSearched(use: object): use is Searched {
  return searchableKey in use;
}
