import type { Actor } from '@heynixie/core';
import { requireCaller } from './sessions/require-caller.ts';
import type { RequestContext, SignInErrors } from './types.ts';

// The token check ran before the call, so each refusal here is one the contract declares.
export function requireOwner(context: RequestContext, errors: SignInErrors): Actor {
  return requireCaller(context, errors).actor;
}
