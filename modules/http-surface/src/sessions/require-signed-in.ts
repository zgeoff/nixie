// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { ORPCError } from '@orpc/server';
import { match } from 'ts-pattern';
import type { SignIn } from '../types.ts';

export interface SignInErrors {
  readonly UNAUTHORIZED: () => Error;
  readonly STOPPED: () => Error;
  readonly FORBIDDEN: () => Error;
  readonly SESSION_LOCKED: () => Error;
}

export type SignedIn = Extract<SignIn, { readonly kind: 'signed-in' | 'reader' }>;

// Whoever sent the request, with a session or a reader's token. Only a signed-out request answers
// UNAUTHORIZED, so a client signs the owner out only when the session is really gone; a failed check
// answers 500.
export function requireSignedIn(signIn: SignIn, errors: SignInErrors): SignedIn {
  return match(signIn)
    .returnType<SignedIn>()
    .with({ kind: 'signed-in' }, { kind: 'reader' }, (signedIn) => signedIn)
    .with({ kind: 'stopped' }, () => {
      throw errors.STOPPED();
    })
    .with({ kind: 'failed' }, (failed) => {
      throw new ORPCError('INTERNAL_SERVER_ERROR', { cause: failed.error });
    })
    .with({ kind: 'signed-out' }, () => {
      throw errors.UNAUTHORIZED();
    })
    .exhaustive();
}
