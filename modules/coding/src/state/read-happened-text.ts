import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { CODING_KINDS } from '../constants.ts';
import { happenedPayload } from '../record/happened-payload.ts';
import type { CodingScope } from '../types.ts';

// What the session said in each event, under the event's ID, or null for one with no words left.
export async function readHappenedText(
  tx: ReadTx<CodingScope>,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, string | null>> {
  const payloads = await tx.readPayloads(eventIDs);

  return new Map(
    eventIDs.map((id) => {
      const read = payloads.get(id);

      return [
        id,
        read?.kind === 'present'
          ? parseStored(CODING_KINDS.happened, happenedPayload, read.payload).text
          : null,
      ];
    }),
  );
}
