import type { OpenStore } from '../open-reported-store.ts';
import type { RefusedRestore } from './types.ts';

// Both inspection and the final writable open can encounter a competing lock or an I/O error.
export function buildLiveRefusal(
  issue: Extract<OpenStore, { kind: 'locked' | 'unreadable' }>,
): RefusedRestore {
  if (issue.kind === 'locked') {
    return {
      kind: 'refused',
      reason: 'store-locked',
      detail: `${issue.path} is locked by another program, such as a database tool; try again once it has ended`,
    };
  }

  return {
    kind: 'refused',
    reason: 'store-unreadable',
    detail: `${issue.path}: ${issue.reason}; check that this user can read and write the store and its folder, and that the disk has room, then try again`,
  };
}
