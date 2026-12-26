import type { InstalledUse, WiredRead, WiredTx } from '@heynixie/kernel';
import type { OwnerSearch, SearchDeclaration, SearchReadTx, SearchWriteTx } from '../types.ts';

// The service key, which is also the name of the search service's owner.
export const SEARCH_SERVICE = 'search';

// Joins a use to the running search. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.search.attach');

// The using feature's own transactions, as far as search's access picks them.
export interface SearchBinding {
  readonly feature: string;
  readonly runPort: <R>(wired: WiredTx, work: (tx: SearchWriteTx) => Promise<R>) => Promise<R>;
  readonly enterRead: (wired: WiredRead) => SearchReadTx;
}

export interface AttachedParts {
  readonly name?: string;
  readonly keepsFunctionWords?: true;
  readonly declarations: readonly SearchDeclaration[];

  // Returns the release, which the service calls when it closes or builds the search again.
  readonly attach: (search: OwnerSearch) => () => void;
  readonly readBinding: () => SearchBinding;
}

export interface Attachable {
  readonly [attachKey]: AttachedParts;
}

export function pickAttachable(installed: InstalledUse): Attachable | null {
  const use: object = installed.use;

  return isAttachable(use) ? use : null;
}

function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
