import type { ReadTx } from '@heynixie/kernel';
import type { DeviceScope } from '../types.ts';
import { pickDeviceName } from './pick-device-name.ts';
import { readSession } from './read-session.ts';

// The name of the device that the session signed in on, or null for a session that nixie does not know
// or whose name was forgotten.
export async function readDeviceName(
  tx: ReadTx<DeviceScope>,
  sessionID: string,
): Promise<string | null> {
  const session = await readSession(tx, 'session_id', sessionID);

  if (session === undefined) {
    return null;
  }

  const opened = await tx.readPayload(session.enrolled_event_id);

  return pickDeviceName(opened);
}
