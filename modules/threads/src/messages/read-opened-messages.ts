import type { ReadTx } from '@heynixie/kernel';
import type { AnyMessageType, Message, ThreadsScope } from '../types.ts';
import { readMessagePayload } from './read-message-payload.ts';
import { toMessage } from './to-message.ts';
import type { MessageRow } from './to-message.ts';

// The messages of the rows, in their order, with what each says, or null once that was erased.
export async function readOpenedMessages(
  tx: ReadTx<ThreadsScope>,
  rows: readonly MessageRow[],
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<readonly Message[]> {
  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return Promise.all(
    rows.map(async (row) => {
      const said = await readMessagePayload(tx.wired, row, payloads.get(row.event_id), types);

      return toMessage(row, said, types);
    }),
  );
}
