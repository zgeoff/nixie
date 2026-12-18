import { done, meaning } from '@heynixie/kernel';
import type { Operation, PayloadOpened } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_TASKS } from '../constants.ts';
import { listJobsInput } from '../inputs/list-jobs-input.ts';
import { toTriggerJson } from '../jobs/to-trigger-json.ts';
import { findEventText } from '../state/find-event-text.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import { parseTriggerColumn } from '../state/parse-trigger-column.ts';
import { toSubjectID } from '../to-subject-id.ts';
import type { JobRow, TasksScope } from '../types.ts';

const jobView = z.object({
  jobID: meaning.id('tasks.job'),
  name: z.string().nullable(),
  trigger: z.record(z.string(), z.unknown()),
  tools: z.array(z.string()),
  state: z.enum(['scheduled', 'unscheduled', 'spent']),
  nextFireAtMs: meaning.time().nullable(),
  fires: z.int(),
  skips: z.int(),
  taskID: meaning.id('tasks.task'),
  createdAtMs: meaning.time(),
});

const listJobsOutput = z.object({ jobs: z.array(jobView) });

export function buildListJobs(): Operation<
  TasksScope,
  z.infer<typeof listJobsInput>,
  z.infer<typeof listJobsOutput>
> {
  return {
    description:
      'Lists scheduled jobs with their ID, name, schedule, tools, state, next run time and ' +
      'counts of runs and skips. Set include to all for jobs that have ended too.',
    toolName: 'tasks_jobs',
    input: listJobsInput,
    output: listJobsOutput,
    impact: () => READS_TASKS,
    describe: (input) => ({
      sentence: input.include === 'all' ? 'List every job' : 'List scheduled jobs',
      fields: [],
      approvingChangesNothing: true,
    }),
    apply: async (tx, input) => {
      const query = tx.db
        .selectFrom('tasks_jobs')
        .selectAll()
        .orderBy('created_at_ms')
        .orderBy('job_id');

      const rows = await (
        input.include === 'all' ? query : query.where('state', '=', 'scheduled')
      ).execute();

      const payloads = await tx.readPayloads(rows.map((row) => row.scheduled_event_id));

      return done({
        jobs: rows.map((row) => buildJobView(row, payloads.get(row.scheduled_event_id))),
      });
    },
  };
}

function buildJobView(row: JobRow, scheduled: PayloadOpened | undefined): z.infer<typeof jobView> {
  return {
    jobID: toSubjectID(row.job_id, 'tasks.job'),
    name: findEventText(scheduled, 'name'),
    trigger: toTriggerJson(parseTriggerColumn(row.trigger)),
    tools: [...parseToolsColumn(row.tools)],
    state: row.state,
    nextFireAtMs: row.next_fire_at_ms,
    fires: row.fires,
    skips: row.skips,
    taskID: toSubjectID(row.task_id, 'tasks.task'),
    createdAtMs: row.created_at_ms,
  };
}
