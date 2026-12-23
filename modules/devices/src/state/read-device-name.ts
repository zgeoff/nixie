import type { ReadTx } from '@heynixie/kernel';
import type { DeviceScope } from '../types.ts';
import { readSessionNames } from './read-session-names.ts';
import { readSession } from './read-session.ts';

// The name of the device that the session signed in on, or null for a session that nixie does not know
// or whose name can't be read.
export async function readDeviceName(
  tx: ReadTx<DeviceScope>,
  sessionID: string,
): Promise<string | null> {
  const session = await readSession(tx, 'session_id', sessionID);

  if (session === undefined) {
    return null;
  }

  const [name = null] = await readSessionNames(tx, [session]);

  return name;
}
