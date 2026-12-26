import type { ConnectedServer } from '../types.ts';
import type { ServerTimes } from './collect-listings.ts';
import { isSignInNeeded } from './is-sign-in-needed.ts';

export interface ServerTrouble {
  readonly why: 'needs-sign-in' | 'unreachable';

  // null for a server that waits for the user.
  readonly nextTryAtMs: number | null;
}

// Why a call to the server can't work now, or null. A server that failed its last listing counts as
// unreachable until its next try is due.
export function findTrouble(
  server: ConnectedServer | null,
  times: ReadonlyMap<string, ServerTimes>,
  nowMs: number,
): ServerTrouble | null {
  if (server === null) {
    return null;
  }

  if (isSignInNeeded(server)) {
    return { why: 'needs-sign-in', nextTryAtMs: null };
  }

  const retry = times.get(server.id)?.retry ?? null;

  return retry === null || retry.retryAtMs <= nowMs
    ? null
    : { why: 'unreachable', nextTryAtMs: retry.retryAtMs };
}
