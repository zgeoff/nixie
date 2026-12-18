import type { WiredPort, WriteTx } from '@heynixie/kernel';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';
import { readSession } from '../state/read-session.ts';
import type { DeviceScope } from '../types.ts';

interface Revocation {
  readonly sessionID: string;
  readonly revokedBy: string;
  readonly actionDigest: string | null;

  readonly onSessionEnd: readonly WiredPort<[sessionID: string], void>[];
}

// Ends the session with what each feature keeps for it. What the session started goes on: it is yours,
// not the device's.
// The time the session was revoked, now or earlier, or null for a session this install never had.
export async function writeRevocation(
  tx: WriteTx<DeviceScope>,
  revocation: Revocation,
): Promise<number | null> {
  const session = await readSession(tx, 'session_id', revocation.sessionID);

  if (session === undefined) {
    return null;
  }

  if (session.revoked_at_ms !== null) {
    return session.revoked_at_ms;
  }

  const event = await tx.append({
    kind: 'devices.revoked',
    subject: { type: SESSION_SUBJECT_TYPE, id: session.session_id },
    payload: { revokedBy: revocation.revokedBy, actionDigest: revocation.actionDigest },
  });

  for (const endForFeature of revocation.onSessionEnd) {
    await endForFeature(tx.wired, session.session_id);
  }

  return event.atMs;
}
