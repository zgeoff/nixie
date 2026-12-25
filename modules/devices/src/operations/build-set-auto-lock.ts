import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { SESSION_IMPACT, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { findCauseSession } from '../life/find-cause-session.ts';
import type { SessionKinds } from '../session-kinds/resolve-session-kinds.ts';
import { readSession } from '../state/read-session.ts';
import type { DeviceKit } from '../types.ts';
import { ownBrowserRefusal } from './own-browser-refusal.ts';

// Counts as a touch, so the whole time runs from now.
export function buildSetAutoLock(
  kit: DeviceKit,
  kinds: SessionKinds,
  onChanged: (sessionID: string) => void,
) {
  return kit.operation({
    description:
      'Sets after how many minutes without a key, pointer or touch the browser that asks locks itself, or null for never.',
    input: deviceInputs.setAutoLock,
    output: z.null(),
    refusal: ownBrowserRefusal,
    describeRefusal: () => `Only a signed-in ${kinds.first.name} can lock itself.`,
    impact: () => SESSION_IMPACT,
    describe: (input) => ({
      sentence:
        input.afterMinutes === null
          ? 'Never lock this browser by itself'
          : `Lock this browser after ${String(input.afterMinutes)} minutes untouched`,
      fields: [],
    }),
    apply: async (tx, input) => {
      const sessionID = findCauseSession(tx.action.cause);

      const session =
        sessionID === null ? undefined : await readSession(tx, 'session_id', sessionID);

      if (session === undefined || kinds.findKind(session.session_kind) !== kinds.first) {
        return refuse({ kind: 'wrong-session' });
      }

      await tx.append({
        kind: 'devices.auto-lock-set',
        subject: { type: SESSION_SUBJECT_TYPE, id: session.session_id },
        copies: [],
        payload: { afterMinutes: input.afterMinutes },
      });

      tx.afterCommit(() => {
        onChanged(session.session_id);
      });

      return done(null);
    },
  });
}
