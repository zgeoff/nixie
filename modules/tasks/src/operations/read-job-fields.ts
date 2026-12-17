import type { DescriptionField, ReadTx } from '@heynixie/kernel';
import { readEventText } from '../state/read-event-text.ts';
import { readJobRow } from '../state/read-job-row.ts';
import type { TasksScope } from '../types.ts';

// The job's name, for a question that names the job.
export async function readJobFields(
  tx: ReadTx<TasksScope>,
  jobID: string,
): Promise<DescriptionField[]> {
  const row = await readJobRow(tx, jobID);

  const name = row === null ? null : await readEventText(tx, row.scheduled_event_id, 'name');

  return [{ label: 'Job', value: name ?? jobID }];
}
