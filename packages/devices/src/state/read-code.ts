import type { WriteTx } from '@heynixie/core';
import type { CodeRow } from '../types.ts';
import { readColumns } from './read-columns.ts';

export function readCode(
  tx: WriteTx,
  key: 'code_id' | 'code_digest',
  value: string,
): CodeRow | undefined {
  const row = tx.get(`SELECT * FROM devices_codes WHERE ${key} = ?`, value);

  if (row === undefined) {
    return undefined;
  }

  const columns = readColumns(row);

  return {
    code_id: columns.text('code_id'),
    code_digest: columns.text('code_digest'),
    issued_by: columns.optionalText('issued_by'),
    expires_at_ms: columns.integer('expires_at_ms'),
    used_by: columns.optionalText('used_by'),
  };
}
