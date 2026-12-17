import type { ChangeKind } from './types.ts';

// The key that carries a versioned type's internals to the import entry.
export const versionsKey = Symbol('versions');

// The clear field that holds the helpers' own envelope fields.
export const VERSIONS_CLEAR_KEY = 'versions';

export const KIND_SUFFIXES = {
  write: 'written',
  edit: 'edited',
  retire: 'retired',
  restore: 'restored',
  flag: 'flagged',
} as const satisfies Record<ChangeKind, string>;
