import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { pickSessionID } from '../pick-session-id.ts';
import type { DeviceScope } from '../types.ts';
import { readDeviceName } from './read-device-name.ts';
import { readSession } from './read-session.ts';

export async function readSessionLabel(
  tx: ReadTx<DeviceScope>,
  cause: readonly SubjectRef[],
): Promise<string | null> {
  const sessionID = pickSessionID(cause);

  if (sessionID === null) {
    return null;
  }

  const session = await readSession(tx, 'session_id', sessionID);

  return session === undefined ? null : readDeviceName(tx, session.enrolled_event_id);
}
