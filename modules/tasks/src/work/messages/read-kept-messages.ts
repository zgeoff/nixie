import type { ReadTx } from '@heynixie/kernel';
import { pickEventWords } from '../../state/pick-event-words.ts';
import type { TaskKeptRow, TasksScope } from '../../types.ts';
import { parseKeptPayload } from '../state/parse-kept-payload.ts';
import type { KeptWords } from '../state/parse-kept-payload.ts';

export interface KeptMessage {
  readonly row: TaskKeptRow;

  // null once the words were forgotten.
  readonly words: KeptWords | null;
}

// What others wrote to the task since its last start, the oldest first.
export async function readKeptMessages(
  tx: ReadTx<TasksScope>,
  taskID: string,
): Promise<readonly KeptMessage[]> {
  const rows = await tx.db
    .selectFrom('tasks_kept')
    .selectAll()
    .where('task_id', '=', taskID)
    .orderBy('seq')
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return rows.map((row) => ({
    row,
    words: pickEventWords(payloads.get(row.event_id), parseKeptPayload),
  }));
}
