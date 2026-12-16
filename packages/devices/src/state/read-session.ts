import type { WriteTx } from '@heynixie/core';
import type { SessionRow } from '../types.ts';
import { readColumns } from './read-columns.ts';

export function readSession(
  tx: WriteTx,
  key: 'session_id' | 'token_digest',
  value: string,
): SessionRow | undefined {
  const row = tx.get(`SELECT * FROM devices_sessions WHERE ${key} = ?`, value);

  if (row === undefined) {
    return undefined;
  }

  const columns = readColumns(row);

  return {
    session_id: columns.text('session_id'),
    code_id: columns.text('code_id'),
    enrolled_event_id: columns.text('enrolled_event_id'),
    token_digest: columns.text('token_digest'),
    created_at_ms: columns.integer('created_at_ms'),
    last_used_at_ms: columns.integer('last_used_at_ms'),
    revoked_at_ms: columns.optionalInteger('revoked_at_ms'),
  };
}
