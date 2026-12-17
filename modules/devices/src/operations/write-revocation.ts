import type { WriteTx } from '@heynixie/core';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';
import { readSession } from '../state/read-session.ts';

interface Revocation {
  readonly sessionID: string;
  readonly revokedBy: string;
  readonly actionDigest: string | null;
}

// The time the session was revoked, now or earlier, or null for a session this install never had.
export function writeRevocation(tx: WriteTx, revocation: Revocation): number | null {
  const session = readSession(tx, 'session_id', revocation.sessionID);

  if (session === undefined) {
    return null;
  }

  if (session.revoked_at_ms !== null) {
    return session.revoked_at_ms;
  }

  const event = tx.append({
    kind: 'devices.revoked',
    subject: { type: SESSION_SUBJECT_TYPE, id: session.session_id },
    payload: { revokedBy: revocation.revokedBy, actionDigest: revocation.actionDigest },
  });

  return event.atMs;
}
