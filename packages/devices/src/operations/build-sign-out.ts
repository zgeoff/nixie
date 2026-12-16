import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { parseSignOutInput } from '../inputs/parse-sign-out-input.ts';
import type { SignOutInput, SignedOut } from '../types.ts';
import { writeRevocation } from './write-revocation.ts';

// A session ends itself: the same revocation as revoke, with no client action to keep.
export function buildSignOut(): Operation<SignOutInput, SignedOut> {
  return operation<SignOutInput, SignedOut>({
    parse: parseSignOutInput,
    run(tx, input) {
      const signedOutAtMs = writeRevocation(tx, {
        sessionID: input.sessionID,
        revokedBy: input.sessionID,
        actionDigest: null,
      });

      return signedOutAtMs === null ? { kind: 'not-found' } : { kind: 'signed-out', signedOutAtMs };
    },
  });
}
