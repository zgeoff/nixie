import type { WriteTx } from '@heynixie/kernel';
import { SESSION_SUBJECT_TYPE, USED_INTERVAL_MS } from '../constants.ts';
import type { DeviceScope } from '../types.ts';
import { isSessionLive } from './is-session-live.ts';
import { readSession } from './read-session.ts';

// Records a live session's use, at most once an hour, so a busy client writes few events. A lapsed,
// revoked or unknown session records nothing.
export async function writeSessionUse(tx: WriteTx<DeviceScope>, sessionID: string): Promise<void> {
  const session = await readSession(tx, 'session_id', sessionID);

  if (
    session === undefined ||
    !isSessionLive(session, tx.nowMs) ||
    tx.nowMs - session.last_used_at_ms < USED_INTERVAL_MS
  ) {
    return;
  }

  await tx.append({
    kind: 'devices.used',
    subject: { type: SESSION_SUBJECT_TYPE, id: session.session_id },
    copies: [],
    payload: {},
  });
}
