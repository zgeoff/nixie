import type { ReadTx } from '@heynixie/kernel';
import { done, meaning } from '@heynixie/kernel';
import { z } from 'zod';
import { SESSION_IMPACT } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { digestAction } from '../secrets/digest-action.ts';
import { readAction } from '../state/read-action.ts';
import { readSession } from '../state/read-session.ts';
import type { ActionRow, DeviceKit, DeviceScope, DevicesOptions } from '../types.ts';
import { writeRevocation } from './write-revocation.ts';

const output = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('revoked'), revokedAtMs: meaning.time() }),
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('reused') }),
]);

type Revoked = z.infer<typeof output>;

// Ends a session, another device's or the caller's own. Revoking a revoked session answers the time
// of the first revoke, and so does a retry of the same action.
export function buildRevoke(kit: DeviceKit, ended: DevicesOptions['ended']) {
  return kit.operation({
    description:
      'Signs a device out by its session ID from devices.list. Revoking a revoked session answers the time of the first revoke.',
    input: deviceInputs.revoke,
    output,
    impact: () => SESSION_IMPACT,
    describe: () => ({ sentence: 'Sign a device out', fields: [] }),
    apply: async (tx, input) => {
      const actionDigest = digestAction(tx, input.clientActionID);

      const earlier = await readAction(tx, actionDigest);

      if (earlier !== undefined) {
        const retried = await readRetriedRevocation(tx, earlier, input.sessionID);

        return done(retried);
      }

      const revokedAtMs = await writeRevocation(tx, {
        sessionID: input.sessionID,
        revokedBy: tx.action.actor.id,
        actionDigest,
        isCalledOff: true,
        ended,
      });

      const revoked: Revoked =
        revokedAtMs === null ? { kind: 'not-found' } : { kind: 'revoked', revokedAtMs };

      return done(revoked);
    },
  });
}

async function readRetriedRevocation(
  tx: ReadTx<DeviceScope>,
  earlier: ActionRow,
  sessionID: string,
): Promise<Revoked> {
  if (earlier.procedure !== 'revoke' || earlier.input_key !== sessionID) {
    return { kind: 'reused' };
  }

  const session = await readSession(tx, 'session_id', sessionID);

  const revokedAtMs = session?.revoked_at_ms ?? null;

  return revokedAtMs === null ? { kind: 'not-found' } : { kind: 'revoked', revokedAtMs };
}
