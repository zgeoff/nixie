import type { OwnerSchema, Store } from '../types.ts';

export interface TestStoreSetup {
  readonly owners: readonly OwnerSchema[];
  readonly onCommitHookError: (error: unknown) => void;
}

// Opens a store migrated with the given owners, and closes it when the test finishes.
export type OpenTestStore = (setup: TestStoreSetup) => Promise<Store>;

// One shared test. Each engine runs it with test.each, passing its own opener to run.
export interface StoreCase {
  readonly name: string;
  readonly run: (openStore: OpenTestStore) => Promise<void>;
}
