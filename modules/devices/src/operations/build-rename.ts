import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { RENAME_IMPACT, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { isSessionLive } from '../state/is-session-live.ts';
import { readSession } from '../state/read-session.ts';
import type { DeviceKit } from '../types.ts';
import { unknownSessionRefusal } from './unknown-session-refusal.ts';

// The next message from the device carries the new name, and older ones keep theirs.
export function buildRename(kit: DeviceKit) {
  return kit.operation({
    description: 'Renames a signed-in device by its session ID from devices.list.',
    input: deviceInputs.rename,
    content: ['deviceName'],
    output: z.null(),
    ...unknownSessionRefusal,
    impact: () => RENAME_IMPACT,
    describe: () => ({ sentence: 'Rename a device', fields: [] }),
    apply: async (tx, input) => {
      const session = await readSession(tx, 'session_id', input.sessionID);

      if (session === undefined || !isSessionLive(session, tx.nowMs)) {
        return refuse({ kind: 'not-found' });
      }

      await tx.append({
        kind: 'devices.renamed',
        subject: { type: SESSION_SUBJECT_TYPE, id: session.session_id },
        copies: [],
        payload: { deviceName: input.deviceName },
      });

      return done(null);
    },
  });
}
