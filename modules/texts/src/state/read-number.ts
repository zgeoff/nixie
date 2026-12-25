import type { ActionID, ReadTx } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import type { ConnectedNumber, TextsScope } from '../types.ts';
import { parseConnectedPayload } from './parse-connected-payload.ts';

// The connected number, or null for none. A damaged record throws, so nothing goes out under a number
// that nixie can't read.
export async function readNumber(
  tx: Pick<ReadTx<TextsScope>, 'db' | 'readPayload'>,
): Promise<ConnectedNumber | null> {
  const row = await tx.db.selectFrom('texts_number').selectAll().executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const opened = await tx.readPayload(row.event_id);

  if (opened.kind !== 'present') {
    throw new Error("nixie can't read which number is connected");
  }

  return {
    ...parseConnectedPayload(opened.payload),
    numberID: row.number_id,
    secretRef: row.secret_ref,
    connectedBy: toTagged<ActionID>(row.connected_by),
    sinceSeq: row.since_seq,
    startsAtMs: row.starts_at_ms,
    placeMs: row.place_ms,
  };
}
