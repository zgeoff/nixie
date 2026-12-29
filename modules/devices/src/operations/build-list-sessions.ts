import { done, field } from '@heynixie/kernel';
import { z } from 'zod';
import { READ_IMPACT, SESSION_IDLE_MS } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { findCauseSession } from '../life/find-cause-session.ts';
import type { InputTimes } from '../lock/create-input-times.ts';
import { readSessionNames } from '../state/read-session-names.ts';
import type { DeviceKit } from '../types.ts';

const sessionView = z.object({
  sessionID: z.string(),
  sessionKind: z.string(),

  // null when the sealed name would not open.
  deviceName: field.ownerText().nullable(),
  createdAtMs: field.time(),
  lastUsedAtMs: field.time(),

  // The session that asks for the list.
  isThisOne: z.boolean(),

  // The session whose code signed this one in, or null for a code from the host.
  issuedOn: z.string().nullable(),
  lock: z.enum(['open', 'by-user', 'idle']),
});

// The live sessions, oldest first. A revoked or lapsed session is gone from the list.
export function buildListSessions(kit: DeviceKit, inputs: InputTimes) {
  return kit.operation({
    description:
      'Lists signed-in devices, oldest first. isThisOne identifies the browser that requested the list and is false for every device when you ask.',
    input: deviceInputs.none,
    output: z.array(sessionView),
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the signed-in devices', fields: [] }),
    apply: async (tx) => {
      const rows = await tx.db
        .selectFrom('devices_sessions')
        .selectAll()
        .where('revoked_at_ms', 'is', null)
        .where('last_used_at_ms', '>=', tx.nowMs - SESSION_IDLE_MS)
        .orderBy('created_at_ms')
        .orderBy('session_id')
        .execute();

      const names = await readSessionNames(tx, rows);

      const asking = findCauseSession(tx.action.cause);

      return done(
        rows.map((row, index) => ({
          sessionID: row.session_id,
          sessionKind: row.session_kind,
          deviceName: names[index] ?? null,
          createdAtMs: row.created_at_ms,
          lastUsedAtMs: row.last_used_at_ms,
          isThisOne: row.session_id === asking,
          issuedOn: row.issued_on,
          lock: inputs.getLock(row, tx.nowMs).by,
        })),
      );
    },
  });
}
