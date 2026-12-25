import { parseStored } from '@heynixie/kernel';
import type { EventID, ReadTx, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { TOOL_USED } from '../constants.ts';
import type { CallsScope } from '../types.ts';

export interface ToolLine {
  readonly seq: number;
  readonly eventID: EventID;
  readonly text: string;
  readonly copies: readonly SubjectRef[];
}

const words = z.object({ text: z.string() });
const subjects = z.array(z.object({ type: z.string(), id: z.string() }));

// What the tools of a call gave back, oldest first, without what was forgotten and without the
// instructions of a tool, which say nothing of the call.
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
            eventID: row.event_id,
            text: parseStored(TOOL_USED, words, opened.payload).text,
            copies: subjects.parse(JSON.parse(row.copies)),
          },
        ]
      : [];
  });
}
