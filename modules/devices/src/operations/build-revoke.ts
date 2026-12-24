import { done, refuse } from '@heynixie/kernel';
import { SESSION_IMPACT } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { writeSessionEnds } from '../life/write-session-ends.ts';
import type { EndParts } from '../life/write-session-ends.ts';
import { readSessionNames } from '../state/read-session-names.ts';
import { readSession } from '../state/read-session.ts';
import type { DeviceKit } from '../types.ts';
import { endedOutput } from './ended-output.ts';
import { unknownSessionRefusal } from './unknown-session-refusal.ts';

// Ends a session, another device's or the caller's own, and every session made from its codes. One
// that already ended answers that nothing more did.
export function buildRevoke(kit: DeviceKit, endParts: EndParts) {
  return kit.operation({
    description:
      'Signs a device out by its session ID from devices.list, with every device that was signed in from it, and names each one signed out.',
    input: deviceInputs.revoke,
    output: endedOutput,
    ...unknownSessionRefusal,
    impact: () => SESSION_IMPACT,
    describe: () => ({ sentence: 'Sign a device out', fields: [] }),
    apply: async (tx, input) => {
      const session = await readSession(tx, 'session_id', input.sessionID);

      if (session === undefined) {
        return refuse({ kind: 'not-found' });
      }

      const ended = await writeSessionEnds(tx, endParts, {
        sessionIDs: [session.session_id],
        how: 'signed-out',
        endsDescendants: true,
        by: tx.action.actor.id,
      });

      return done({ ended: [...(await readSessionNames(tx, ended))] });
    },
  });
}
