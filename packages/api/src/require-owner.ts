import type { Actor } from '@heynixie/core';
import type { RequestContext } from './types.ts';

// The token check ran before the call; a call without an owner answers UNAUTHORIZED here, so the
// error is the one the contract declares.
export function requireOwner(context: RequestContext, buildUnauthorized: () => Error): Actor {
  if (context.actor === null) {
    throw buildUnauthorized();
  }

  return context.actor;
}
