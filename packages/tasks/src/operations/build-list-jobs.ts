import { operation } from '@heynixie/core';
import type { Operation, WriteTx } from '@heynixie/core';
import { parseListJobsInput } from '../inputs/parse-list-jobs-input.ts';
import { parseJobRow } from '../state/parse-job-row.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import { parseTriggerColumn } from '../state/parse-trigger-column.ts';
import { readEventText } from '../state/read-event-text.ts';
import type { JobRow, JobView, ListJobsInput } from '../types.ts';

export function buildListJobs(): Operation<ListJobsInput, readonly JobView[]> {
  return operation<ListJobsInput, readonly JobView[]>({
    parse: parseListJobsInput,
    run(tx, input) {
      const rows =
        input.include === 'all'
          ? tx.all('SELECT * FROM tasks_jobs ORDER BY created_at_ms, job_id')
          : tx.all(
              "SELECT * FROM tasks_jobs WHERE state = 'scheduled' ORDER BY created_at_ms, job_id",
            );

      return rows.map((row) => readJobView(tx, parseJobRow(row)));
    },
  });
}

function readJobView(tx: WriteTx, row: JobRow): JobView {
  return {
    jobID: row.job_id,
    name: readEventText(tx, row.scheduled_event_id, 'name'),
    trigger: parseTriggerColumn(row.trigger),
    tools: parseToolsColumn(row.tools),
    state: row.state,
    nextFireAtMs: row.next_fire_at_ms,
    fires: row.fires,
    skips: row.skips,
    lastTaskID: row.last_task_id,
    createdAtMs: row.created_at_ms,
  };
}
