import type { ReadTx } from '@heynixie/kernel';
import { done, meaning } from '@heynixie/kernel';
import { z } from 'zod';
import { READ_IMPACT, SESSION_IDLE_MS } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import type { DeviceKit, DeviceScope } from '../types.ts';

const sessionView = z.object({
  sessionID: z.string(),

  // null when the sealed name would not open.
  deviceName: meaning.ownerText().nullable(),
  createdAtMs: meaning.time(),
  lastUsedAtMs: meaning.time(),
});

// The live sessions, oldest first, or the one session a caller names, ended or not, so activity can
// still say which device an old action came from.
export function buildListSessions(kit: DeviceKit) {
  return kit.operation({
    description:
      'Lists the signed-in devices, oldest first. A revoked or lapsed session is left out, unless you name it with sessionID, which lists that one alone.',
    input: deviceInputs.list,
    output: z.array(sessionView),
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the signed-in devices', fields: [] }),
    apply: async (tx, input) => {
      const sessionID = input.sessionID;

      const rows = await tx.db
        .selectFrom('devices_sessions')
        .select(['session_id', 'enrolled_event_id', 'created_at_ms', 'last_used_at_ms'])
        .where((eb) =>
          sessionID === undefined
            ? eb.and([
                eb('revoked_at_ms', 'is', null),
                eb('last_used_at_ms', '>=', tx.nowMs - SESSION_IDLE_MS),
              ])
            : eb('session_id', '=', sessionID),
        )
        .orderBy('created_at_ms')
        .orderBy('session_id')
        .execute();

      const views = [];

      for (const row of rows) {
        views.push({
          sessionID: row.session_id,
          deviceName: await readDeviceName(tx, row.enrolled_event_id),
          createdAtMs: row.created_at_ms,
          lastUsedAtMs: row.last_used_at_ms,
        });
      }

      return done(views);
    },
  });
}

async function readDeviceName(tx: ReadTx<DeviceScope>, eventID: string): Promise<string | null> {
  const opened = await tx.readPayload(eventID);

  const deviceName = opened.kind === 'present' ? opened.payload['deviceName'] : null;

  return typeof deviceName === 'string' ? deviceName : null;
}
