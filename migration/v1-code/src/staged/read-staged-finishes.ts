import type { EventLog } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';
import { z } from 'zod';

const finishedPayload = z.object({ fields: z.object({ result: z.looseObject({}) }) });

// Which of these v1 tool results the staged history still holds, by sequence, of a program that
// ended with a result. A forgotten one holds no more of what its program printed.
export async function readStagedFinishes(
  tx: ReadTransaction,
  log: EventLog,
  sequences: readonly number[],
  eventIDOf: (sequence: number) => string,
): Promise<ReadonlySet<number>> {
  const finished = new Set<number>();

  for (const sequence of sequences) {
    const read = await log.readPayload(tx, eventIDOf(sequence));

    if (read.kind === 'present' && finishedPayload.safeParse(read.payload).success) {
      finished.add(sequence);
    }
  }

  return finished;
}
