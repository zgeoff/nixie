import type { ReadTx } from '@heynixie/kernel';
import type { DeviceScope, SessionRow } from '../types.ts';
import { pickDeviceName } from './pick-device-name.ts';

type NamedSession = Pick<SessionRow, 'enrolled_event_id' | 'renamed_event_id'>;

// The device name of each session, in order, in one read for them all. A name that can't be read is
// null.
export async function readSessionNames(
  tx: ReadTx<DeviceScope>,
  sessions: readonly NamedSession[],
): Promise<readonly (string | null)[]> {
  const payloads = await tx.readPayloads(sessions.map((session) => getNamingEvent(session)));

  return sessions.map((session) => pickDeviceName(payloads.get(getNamingEvent(session))));
}

function getNamingEvent(session: NamedSession): string {
  return session.renamed_event_id ?? session.enrolled_event_id;
}
