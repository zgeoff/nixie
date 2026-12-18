import type { Deliver } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import { writeDelivery } from '../messages/write-task-message.ts';
import { readEventText } from '../state/read-event-text.ts';
import type { JobRow, TasksScope } from '../types.ts';

// Tells the main thread once per slot why the job's run didn't open.
export async function writeUnpricedNotice(
  tx: WriteTx<TasksScope>,
  deliver: Deliver,
  row: JobRow,
  slotMs: number,
): Promise<void> {
  const name = await readEventText(tx, row.scheduled_event_id, 'name');

  await writeDelivery(tx, deliver, {
    key: `${row.job_id}:unpriced:${String(slotMs)}`,
    text: renderUnpricedNotice(name ?? row.job_id),
    source: { type: TASK_SUBJECT_TYPE, id: row.task_id },
  });
}

function renderUnpricedNotice(name: string): string {
  return (
    `The job "${name}" is due, but its run has a dollar limit and the task model has no prices, ` +
    'so it runs nothing until the owner sets the prices.'
  );
}
