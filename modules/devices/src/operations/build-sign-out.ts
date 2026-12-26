import { done, refuse } from '@heynixie/kernel';
import { SESSION_IMPACT } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { findCauseSession } from '../life/find-cause-session.ts';
import { writeSessionEnds } from '../life/write-session-ends.ts';
import type { EndParts } from '../life/write-session-ends.ts';
import { readSessionNames } from '../state/read-session-names.ts';
import type { DeviceKit } from '../types.ts';
import { endedOutput } from './ended-output.ts';
import { unknownSessionRefusal } from './unknown-session-refusal.ts';

// A session ends itself, with every session made from its codes.
export function buildSignOut(kit: DeviceKit, endParts: EndParts) {
  return kit.operation({
    description:
      'Signs out the device that asks, with every device that was signed in from it, and names each one signed out.',
    input: deviceInputs.none,
    output: endedOutput,
    ...unknownSessionRefusal,
    impact: () => SESSION_IMPACT,
    describe: () => ({ sentence: 'Sign this device out', fields: [] }),
    apply: async (tx) => {
      const sessionID = findCauseSession(tx.action.cause);

      if (sessionID === null) {
        return refuse({ kind: 'not-found' });
      }

      const ended = await writeSessionEnds(tx, endParts, {
        sessionIDs: [sessionID],
        how: 'signed-out',
        by: tx.action.actor.id,
      });

      return done({ ended: [...(await readSessionNames(tx, ended))] });
    },
  });
}
