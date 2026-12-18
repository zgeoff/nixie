import { done, meaning } from '@heynixie/kernel';
import { z } from 'zod';
import { SESSION_IMPACT } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import type { DeviceKit, DevicesOptions } from '../types.ts';
import { writeRevocation } from './write-revocation.ts';

const output = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('signed-out'), signedOutAtMs: meaning.time() }),
  z.object({ kind: z.literal('not-found') }),
]);

type SignedOut = z.infer<typeof output>;

// A session ends itself: the same revocation as revoke, with no client action to keep.
export function buildSignOut(kit: DeviceKit, ended: DevicesOptions['ended']) {
  return kit.operation({
    description: 'Ends the session that asks.',
    input: deviceInputs.signOut,
    output,
    impact: () => SESSION_IMPACT,
    describe: () => ({ sentence: 'Sign this device out', fields: [] }),
    apply: async (tx, input) => {
      const signedOutAtMs = await writeRevocation(tx, {
        sessionID: input.sessionID,
        revokedBy: tx.action.actor.id,
        actionDigest: null,
        isCalledOff: false,
        ended,
      });

      const signedOut: SignedOut =
        signedOutAtMs === null ? { kind: 'not-found' } : { kind: 'signed-out', signedOutAtMs };

      return done(signedOut);
    },
  });
}
