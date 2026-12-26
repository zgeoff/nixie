import { ORPCError } from '@orpc/client';

export type SessionFailure = 'signed-out' | 'locked' | 'stopped' | 'unreachable' | 'failed';

// How a failed call bears on the session. Only a refused session signs the owner out. A stopping
// nixie, one out of reach while it restarts, a locked browser and a fault all keep the session.
export function pickSessionFailure(error: unknown): SessionFailure {
  if (!(error instanceof ORPCError)) {
    return 'unreachable';
  }

  if (error.code === 'UNAUTHORIZED') {
    return 'signed-out';
  }

  if (error.code === 'SESSION_LOCKED') {
    return 'locked';
  }

  return error.code === 'STOPPED' ? 'stopped' : 'failed';
}
