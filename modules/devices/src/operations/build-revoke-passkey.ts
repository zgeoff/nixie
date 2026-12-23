import { done, field, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { PASSKEY_IMPACT } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { writePasskeyEnds } from '../passkeys/write-passkey-ends.ts';
import { readPasskey } from '../state/read-passkey.ts';
import type { DeviceKit } from '../types.ts';

// Ends a passkey, the one that tapped for it too. One that already ended answers when it did.
export function buildRevokePasskey(kit: DeviceKit, onEnded: (passkeyID: string) => void) {
  return kit.operation({
    description:
      'Removes a passkey by its ID from devices.list-passkeys, so its tap proves nothing any more. It stays in the list with when it ended.',
    input: deviceInputs.revokePasskey,
    output: z.object({ endedAtMs: field.time() }),
    refusal: z.object({ kind: z.literal('not-found') }),
    describeRefusal: () => 'No passkey has that ID.',
    impact: () => PASSKEY_IMPACT,
    describe: () => ({ sentence: 'Remove a passkey', fields: [] }),
    apply: async (tx, input) => {
      const passkey = await readPasskey(tx, 'passkey_id', input.passkeyID);

      if (passkey === undefined) {
        return refuse({ kind: 'not-found' });
      }

      if (passkey.ended_at_ms !== null) {
        return done({ endedAtMs: passkey.ended_at_ms });
      }

      await writePasskeyEnds(tx, {
        passkeys: [passkey],
        how: 'revoked',
        by: tx.action.actor.id,
        onEnded,
      });

      return done({ endedAtMs: tx.nowMs });
    },
  });
}
