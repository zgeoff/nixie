import type { KeyRing } from '@heynixie/events';
import type { SqliteStore } from '../open-reported-store.ts';

export interface StoreFiles {
  readonly dataPath: string;

  // The file outside the database that holds the root key.
  readonly rootKeyPath: string;
}

export type OpenedKeyedStore =
  | { readonly kind: 'opened'; readonly store: SqliteStore; readonly keyRing: KeyRing }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };
