import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { SESSION_SUBJECT_TYPE, USED_INTERVAL_MS } from '../constants.ts';
import { parseCheckTokenInput } from '../inputs/parse-check-token-input.ts';
import { digestToken } from '../secrets/digest-token.ts';
import { isSessionLive } from '../state/is-session-live.ts';
import { readSession } from '../state/read-session.ts';
import type { CheckTokenInput, CheckedToken } from '../types.ts';

// The session a request's token belongs to, while it is live. Records the session's use at most once
// an hour.
export function buildCheckToken(): Operation<CheckTokenInput, CheckedToken> {
  return operation<CheckTokenInput, CheckedToken>({
    parse: parseCheckTokenInput,
    run(tx, input) {
      const session = readSession(tx, 'token_digest', digestToken(tx, input.token));

      if (session === undefined || !isSessionLive(session, tx.nowMs)) {
        return { kind: 'refused' };
      }

      if (tx.nowMs - session.last_used_at_ms >= USED_INTERVAL_MS) {
        tx.append({
          kind: 'devices.used',
          subject: { type: SESSION_SUBJECT_TYPE, id: session.session_id },
          payload: {},
        });
      }

      return { kind: 'live', sessionID: session.session_id };
    },
  });
}
