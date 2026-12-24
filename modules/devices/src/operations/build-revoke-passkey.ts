import { done, field, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { PASSKEY_IMPACT } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { writePasskeyEnds } from '../passkeys/write-passkey-ends.ts';
import type { PasskeyEndParts } from '../passkeys/write-passkey-ends.ts';
import { readPasskey } from '../state/read-passkey.ts';
import type { DeviceKit, DevicesOptions } from '../types.ts';

const neededForSchema = z.array(z.string()).readonly();

const refusalSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('needed'), neededFor: neededForSchema }),
]);

// Ends a passkey, the one that tapped for it too. One that already ended answers when it did.
export function buildRevokePasskey(
  kit: DeviceKit,
  endParts: PasskeyEndParts,
  readPasskeyNeeds: DevicesOptions['readPasskeyNeeds'],
) {
  return kit.operation({
    description:
      'Removes a passkey by its ID from devices.list-passkeys, so its tap proves nothing any more. It stays in the list with when it ended.',
    input: deviceInputs.revokePasskey,
    output: z.object({ endedAtMs: field.time() }),
    refusal: refusalSchema,
    describeRefusal: (refusal) =>
      refusal.kind === 'not-found'
        ? 'No passkey has that ID.'
        : `Only this passkey opens ${refusal.neededFor.join(' and ')}, so give another one a copy of the lock's key first.`,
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

      const neededFor = await readPasskeyNeeds?.(tx.wired, passkey.passkey_id);

      if (neededFor !== undefined && neededFor.length > 0) {
        return refuse({ kind: 'needed', neededFor });
      }

      await writePasskeyEnds(tx, endParts, {
        passkeys: [passkey],
        how: 'revoked',
        by: tx.action.actor.id,
      });

      return done({ endedAtMs: tx.nowMs });
    },
  });
}
