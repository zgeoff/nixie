import type { ReadTx } from '@heynixie/kernel';
import type { AnyMessageType, Message, ThreadsScope } from '../types.ts';
import { pickTypedPayload } from './pick-typed-payload.ts';
import { toMessage } from './to-message.ts';
import type { MessageRow } from './to-message.ts';

// The messages of the rows, in their order, with what each says, or null once that was erased.
export async function readOpenedMessages(
  tx: ReadTx<ThreadsScope>,
  rows: readonly MessageRow[],
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<readonly Message[]> {
  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return rows.map((row) =>
    toMessage(row, pickTypedPayload(row, payloads.get(row.event_id), types), types),
  );
}
