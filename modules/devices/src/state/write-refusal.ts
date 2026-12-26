import type { WriteTx } from '@heynixie/kernel';
import { SESSION_SUBJECT_TYPE, UNKNOWN_TOKEN_SUBJECT } from '../constants.ts';
import type { DeviceScope } from '../types.ts';
import { readIsRefusalDue } from './read-is-refusal-due.ts';

// Records a refused token, at most once an hour for each session. It asks again here, because two
// requests can both have found it due.
export async function writeRefusal(
  tx: WriteTx<DeviceScope>,
  sessionID: string | null,
): Promise<void> {
  const isDue = await readIsRefusalDue(tx, sessionID);

  if (!isDue) {
    return;
  }

  await tx.append({
    kind: 'devices.token-refused',
    subject:
      sessionID === null ? UNKNOWN_TOKEN_SUBJECT : { type: SESSION_SUBJECT_TYPE, id: sessionID },
    copies: [],
    payload: {},
  });
}
