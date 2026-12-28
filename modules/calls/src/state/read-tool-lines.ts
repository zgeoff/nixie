import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { TOOL_USED } from '../constants.ts';
import type { CallsScope } from '../types.ts';

export interface ToolLine {
  readonly seq: number;
  readonly text: string;
}

const words = z.object({ text: z.string() });

// What the tools of a call gave back, oldest first, without words that expired or that an earlier
// release forgot, and without the instructions of a tool, which say nothing of the call.
export async function readToolLines(
  tx: Pick<ReadTx<CallsScope>, 'db' | 'readPayloads'>,
  callID: string,
): Promise<readonly ToolLine[]> {
  const rows = await tx.db
    .selectFrom('calls_tool_uses')
    .selectAll()
    .where('call_id', '=', callID)
    .where('kind', 'not in', ['gated', 'forgotten'])
    .orderBy('seq')
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return rows.flatMap((row) => {
    const opened = payloads.get(row.event_id);

    return opened?.kind === 'present'
      ? [
          {
            seq: row.seq,
            text: parseStored(TOOL_USED, words, opened.payload).text,
          },
        ]
      : [];
  });
}
