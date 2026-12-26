import { done, refuse } from '@heynixie/kernel';
import { READ_IMPACT } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { findCauseSession } from '../life/find-cause-session.ts';
import type { InputTimes } from '../lock/create-input-times.ts';
import { lockViewOutput } from '../lock/lock-view-output.ts';
import { toLockView } from '../lock/to-lock-view.ts';
import { readSession } from '../state/read-session.ts';
import type { DeviceKit } from '../types.ts';
import { unknownSessionRefusal } from './unknown-session-refusal.ts';

export function buildReadLock(kit: DeviceKit, inputs: InputTimes) {
  return kit.operation({
    description:
      'Says whether the browser that asks is locked, and when it locks itself. lockNumber names this lock when you unlock it.',
    input: deviceInputs.none,
    output: lockViewOutput,
    ...unknownSessionRefusal,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'Read the lock of this browser', fields: [] }),
    apply: async (tx) => {
      const sessionID = findCauseSession(tx.action.cause);

      const session =
        sessionID === null ? undefined : await readSession(tx, 'session_id', sessionID);

      return session === undefined
        ? refuse({ kind: 'not-found' })
        : done(toLockView(inputs.getLock(session, tx.nowMs), tx.nowMs));
    },
  });
}
