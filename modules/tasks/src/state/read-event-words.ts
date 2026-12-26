import type { ReadTx } from '@heynixie/kernel';
import type { TasksScope } from '../types.ts';
import { pickEventWords } from './pick-event-words.ts';

// What one sealed event says, read by its kind's parser, or null once nothing can read it.
export async function readEventWords<Words>(
  tx: ReadTx<TasksScope>,
  eventID: string,
  parse: (payload: unknown) => Words,
): Promise<Words | null> {
  const opened = await tx.readPayload(eventID);

  return pickEventWords(opened, parse);
}
