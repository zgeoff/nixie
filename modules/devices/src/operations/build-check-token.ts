import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { READ_IMPACT, USED_INTERVAL_MS } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { digestToken } from '../secrets/digest-token.ts';
import { isSessionLive } from '../state/is-session-live.ts';
import { readSession } from '../state/read-session.ts';
import type { DeviceKit } from '../types.ts';

const output = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('live'),
    sessionID: z.string(),
    sessionKind: z.string(),
    isUseDue: z.boolean(),
  }),
  z.object({ kind: z.literal('refused') }),
]);

// The session a request's token belongs to, while it is live. It writes nothing, so a check stays a
// routine read; isUseDue says an hour has passed since the session's recorded use.
export function buildCheckToken(kit: DeviceKit) {
  return kit.operation({
    description:
      'Answers which live session a token belongs to, or refused, and whether its use is due to be recorded.',
    input: deviceInputs.checkToken,
    content: ['token'],
    output,
    secret: { input: ['token'] },
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: "Check a device's session token", fields: [] }),
    apply: async (tx, input) => {
      const session = await readSession(tx, 'token_digest', digestToken(tx, input.token));

      if (session === undefined || !isSessionLive(session, tx.nowMs)) {
        return done({ kind: 'refused' as const });
      }

      return done({
        kind: 'live' as const,
        sessionID: session.session_id,
        sessionKind: session.session_kind,
        isUseDue: tx.nowMs - session.last_used_at_ms >= USED_INTERVAL_MS,
      });
    },
  });
}
