import type { SubjectRef } from '../core-tier/types.ts';

// Work that may use only these things of one type. An empty list allows none of them, and a type
// that no limit names stays open.
export interface UseLimit {
  readonly type: string;
  readonly in: readonly string[];
}

// Whether work under these limits may use the thing: each limit on its type must list it.
export function isUseAllowed(onlyUses: readonly UseLimit[], used: SubjectRef): boolean {
  return onlyUses.every((limit) => limit.type !== used.type || limit.in.includes(used.id));
}
