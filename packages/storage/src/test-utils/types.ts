import type { Store } from '../types.ts';

// Opens a store on a database file at path. The suites close every store they open.
export type OpenTestStore = (path: string) => Store;

// One shared test. The adapter runs it with test.each, passing its own opener to run.
export interface StoreCase {
  readonly name: string;
  readonly run: (openStore: OpenTestStore) => void;
}
