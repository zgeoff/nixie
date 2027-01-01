import type { KeyRing } from '@heynixie/events';
import type { SqliteStore } from '../open-reported-store.ts';

export interface CheckedFile {
  readonly kind: 'checked';
  readonly damage: string | null;
  readonly probeUnchanged: (realPath: string) => boolean;
}

export interface StoreFiles {
  readonly dataPath: string;

  // The file outside the database that holds the root key.
  readonly rootKeyPath: string;
}

export type OpenedKeyedStore =
  | {
      readonly kind: 'opened';
      readonly store: SqliteStore;
      readonly keyRing: KeyRing;

      // The root key in each form that a text writes it, for the vault to scrub.
      readonly rootKeyTexts: readonly string[];
    }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };
