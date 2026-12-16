import type { WriteTx } from '@heynixie/core';
import { match } from 'ts-pattern';
import type { ActionRow } from '../types.ts';
import { readColumns } from './read-columns.ts';

export function readAction(tx: WriteTx, actionDigest: string): ActionRow | undefined {
  const row = tx.get('SELECT * FROM devices_actions WHERE action_digest = ?', actionDigest);

  if (row === undefined) {
    return undefined;
  }

  const columns = readColumns(row);

  const procedure = match(columns.text('procedure'))
    .with('issue-code', 'enrol', 'revoke', (named) => named)
    .otherwise((value) => {
      throw new Error(`devices_actions holds an unknown procedure ${value}`);
    });

  return {
    procedure,
    input_key: columns.text('input_key'),
    subject_id: columns.text('subject_id'),
  };
}
