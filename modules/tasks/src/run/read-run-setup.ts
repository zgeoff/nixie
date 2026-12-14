import { parseJSONObject } from '@heynixie/log/records';
import type { Transaction } from 'kysely';
import { callRunnerKey } from '../call/call-task-options';
import type { ReportShape } from '../report/types';
import { taskCreatedCodec } from '../task/codec/task-created-codec';
import type { TaskLimits, TaskReport, TasksTables } from '../types';
import { conversationTaskID } from '../utils/conversation-task-id';

export interface RunSetup {
  readonly startedBy: string;
  readonly report: TaskReport;
  readonly limits: TaskLimits;

  // a runner that keeps its own options declares no report shape
  readonly reportShape: ReportShape | null;
}

// A task that has neither options nor an envelope, or whose starter is gone from its row, has no
// setup: nixie opens no task run for it.
export async function readRunSetup(
  tx: Transaction<unknown>,
  taskID: string,
): Promise<RunSetup | null> {
  const db = tx.$extendTables<TasksTables>();

  const task = await db
    .selectFrom('tasks')
    .innerJoin('records', 'records.sequence', 'tasks.created_sequence')
    .leftJoin('tasks as parent', 'parent.task_id', 'tasks.started_by')
    .leftJoin('records as starter', 'starter.sequence', 'parent.created_sequence')
    .select(['tasks.started_by', 'records.payload', 'starter.payload as starter'])
    .where('tasks.task_id', '=', taskID)
    .executeTakeFirst();

  if (task === undefined || task.started_by === null) {
    return null;
  }

  const created = taskCreatedCodec.decode(parseJSONObject(task.payload));
  const source = created.options ?? created.envelope;

  // A spoken task can outlive the call. Route its report to the durable conversation.
  const fromCall =
    task.starter !== null && parseJSONObject(task.starter)['runner'] === callRunnerKey;

  return source === undefined
    ? null
    : {
        startedBy: fromCall ? conversationTaskID : task.started_by,
        report: source.report,
        limits: source.limits,
        reportShape: created.options?.reportShape ?? null,
      };
}
