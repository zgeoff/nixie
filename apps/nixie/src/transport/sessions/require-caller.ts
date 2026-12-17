// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { Caller, SignIn } from '../types.ts';

interface SignInErrors {
  readonly UNAUTHORIZED: () => Error;
  readonly STOPPED: () => Error;
}

// The request's live session. Only a signed-out request answers UNAUTHORIZED, so a client signs the
// owner out only when the session is really gone; a failed check answers 500.
export function requireCaller(signIn: SignIn, errors: SignInErrors): Caller {
  if (signIn.kind === 'signed-in') {
    return signIn.caller;
  }

  if (signIn.kind === 'stopped') {
    throw errors.STOPPED();
  }

  if (signIn.kind === 'failed') {
    throw new Error(`the session check failed: ${signIn.reason}`);
  }

  throw errors.UNAUTHORIZED();
}
