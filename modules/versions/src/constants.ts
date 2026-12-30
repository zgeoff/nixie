import type { ChangeKind } from './types.ts';

// The flag that lets every agent see an item. Old logs hold flag events of other names, which no
// item type may take again.
export const SYSTEM_FLAG = 'system';

// The clear field that holds the helpers' own envelope fields.
export const VERSIONS_CLEAR_KEY = 'versions';

export const KIND_SUFFIXES = {
  write: 'written',
  edit: 'edited',
  retire: 'retired',
  restore: 'restored',
  flag: 'flagged',
} as const satisfies Record<ChangeKind, string>;
