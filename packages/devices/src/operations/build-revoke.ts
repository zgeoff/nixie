import { operation } from '@heynixie/core';
import type { Operation, WriteTx } from '@heynixie/core';
import { parseRevokeInput } from '../inputs/parse-revoke-input.ts';
import { digestAction } from '../secrets/digest-action.ts';
import { isSessionLive } from '../state/is-session-live.ts';
import { readAction } from '../state/read-action.ts';
import { readSession } from '../state/read-session.ts';
import type { ActionRow, RevokeInput, Revoked } from '../types.ts';
import { writeRevocation } from './write-revocation.ts';

// A live session ends another session, or itself. Revoking a revoked session answers the time of
// the first revoke, and so does a retry of the same action.
export function buildRevoke(): Operation<RevokeInput, Revoked> {
  return operation<RevokeInput, Revoked>({
    parse: parseRevokeInput,
    run(tx, input) {
      const caller = readSession(tx, 'session_id', input.callerSessionID);

      if (caller === undefined || !isSessionLive(caller, tx.nowMs)) {
        return { kind: 'caller-not-live' };
      }

      const actionDigest = digestAction(tx, input.clientActionID);
      const earlier = readAction(tx, actionDigest);

      if (earlier !== undefined) {
        return readRetriedRevocation(tx, earlier, input.sessionID);
      }

      const revokedAtMs = writeRevocation(tx, {
        sessionID: input.sessionID,
        revokedBy: caller.session_id,
        actionDigest,
      });

      return revokedAtMs === null ? { kind: 'not-found' } : { kind: 'revoked', revokedAtMs };
    },
  });
}

function readRetriedRevocation(tx: WriteTx, earlier: ActionRow, sessionID: string): Revoked {
  if (earlier.procedure !== 'revoke' || earlier.input_key !== sessionID) {
    return { kind: 'reused' };
  }

  const session = readSession(tx, 'session_id', sessionID);
  const revokedAtMs = session?.revoked_at_ms ?? null;

  return revokedAtMs === null ? { kind: 'not-found' } : { kind: 'revoked', revokedAtMs };
}
