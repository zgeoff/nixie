import type { WriteTx } from '@heynixie/core';
import { JOB_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import { readEventText } from '../state/read-event-text.ts';
import type { JobRow } from '../types.ts';

// Starts the task of one fire, with the job's name, brief and tools. Its start copies the job, so
// forgetting the job erases the task's words too. Null when the job's words cannot be read.
export function writeJobTask(tx: WriteTx, row: JobRow): string | null {
  const name = readEventText(tx, row.scheduled_event_id, 'name');
  const brief = readEventText(tx, row.scheduled_event_id, 'brief');

  if (name === null || brief === null) {
    return null;
  }

  const taskID = tx.newID();

  tx.append({
    kind: 'tasks.started',
    subject: { type: TASK_SUBJECT_TYPE, id: taskID },
    references: [{ role: 'copies', target: { type: JOB_SUBJECT_TYPE, id: row.job_id } }],
    open: {
      nameDigest: tx.fingerprint(name),
      briefDigest: tx.fingerprint(brief),
      tools: parseToolsColumn(row.tools),
      jobID: row.job_id,
    },
    payload: { name, brief },
  });

  return taskID;
}
