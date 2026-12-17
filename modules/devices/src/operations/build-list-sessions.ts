import { operation } from '@heynixie/core';
import type { Operation, WriteTx } from '@heynixie/core';
import { SESSION_IDLE_MS } from '../constants.ts';
import { parseNoInput } from '../inputs/parse-no-input.ts';
import { readColumns } from '../state/read-columns.ts';
import type { DeviceSessionView, NoInput } from '../types.ts';

// The live sessions, oldest first. A revoked or lapsed session is gone from the list.
export function buildListSessions(): Operation<NoInput, DeviceSessionView[]> {
  return operation<NoInput, DeviceSessionView[]>({
    parse: parseNoInput,
    run(tx) {
      const rows = tx.all(
        `SELECT session_id, enrolled_event_id, created_at_ms, last_used_at_ms FROM devices_sessions
          WHERE revoked_at_ms IS NULL AND last_used_at_ms >= ?
          ORDER BY created_at_ms, session_id`,
        tx.nowMs - SESSION_IDLE_MS,
      );

      return rows.map((row) => {
        const columns = readColumns(row);

        return {
          sessionID: columns.text('session_id'),
          deviceName: readDeviceName(tx, columns.text('enrolled_event_id')),
          createdAtMs: columns.integer('created_at_ms'),
          lastUsedAtMs: columns.integer('last_used_at_ms'),
        };
      });
    },
  });
}

function readDeviceName(tx: WriteTx, eventID: string): string | null {
  const opened = tx.readPayload(eventID);
  const deviceName = opened.kind === 'present' ? opened.payload['deviceName'] : null;

  return typeof deviceName === 'string' ? deviceName : null;
}
