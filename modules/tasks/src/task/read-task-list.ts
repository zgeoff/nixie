import { parseJSONObject, readRecords } from '@heynixie/log/records';
import { taskRunEndedCodec } from '../run/task-run-ended-codec';
import type { TaskMessaging, TaskProfile, TaskState, TasksContext, TasksTables } from '../types';
import { taskCreatedCodec } from './codec/task-created-codec';
import { readDefinitionTaskVersions } from './read-definition-task-versions';

export interface TaskListQuery {
  readonly callerID: string | null;

  // every task when absent
  readonly limit?: number;

  // lists only the tasks of this definition, which the limit then counts
  readonly definitionID?: string;

  // lists only these tasks, which the limit then counts
  readonly taskIDs?: readonly string[];
}

export interface ListedTask {
  readonly id: string;

  // the sequence of the newest record that changed the task, which orders the list
  readonly updatedSequence: number;
  readonly name: string;
  readonly state: TaskState;
  readonly isPauseRequested: boolean;
  readonly brief: string;
  readonly lastActivityAt: Date;

  readonly model: string | null;
  readonly wakeable: boolean;
  readonly definitionID: string | null;

  // the end cause of the newest task run, or null while it is open or when the task has none
  readonly newestRunEnd: string | null;

  readonly waitingOn?: string;
}

export async function readTaskList(
  context: Pick<TasksContext, 'log' | 'readDefinitionVersion'>,
  messaging: Pick<TaskMessaging, 'directory'>,
  query: TaskListQuery,
): Promise<readonly ListedTask[]> {
  const versionQuery = query.taskIDs === undefined ? {} : { taskIDs: query.taskIDs };

  const definitions = await readDefinitionTaskVersions(context, versionQuery);

  // A definition's task out of force is in no directory, and shows while a task run of it is
  // pending or open, under the name of the version that task run pins.
  const outOfForce = definitions
    .filter((entry) => !entry.isInForce)
    .map((entry): TaskProfile => ({
      taskID: entry.taskID,
      name: entry.version.name,
      brief: entry.version.brief,
      wakeable: false,
      speaker: entry.version.persona === 'default' ? 'persona_task' : 'plain_task',
    }));

  // A profile of the directory is a fallback for a task out of force, so the version that its task
  // run pins wins.
  const profiles = [...outOfForce, ...messaging.directory].filter(
    (profile) =>
      profile.taskID !== query.callerID &&
      (query.taskIDs === undefined || query.taskIDs.includes(profile.taskID)),
  );

  if (profiles.length === 0) {
    return [];
  }

  const db = context.log.writer.db.$extendTables<TasksTables>();

  const rows = await db
    .selectFrom('tasks')
    .innerJoin('records', 'records.sequence', 'tasks.updated_sequence')
    .select([
      'tasks.task_id',
      'tasks.state',
      'tasks.pause_requested',
      'tasks.created_sequence',
      'tasks.updated_sequence',
      'tasks.definition_id',
      'records.recorded_at',
    ])
    .where(
      'tasks.task_id',
      'in',
      profiles.map((profile) => profile.taskID),
    )
    .$if(query.definitionID !== undefined, (builder) =>
      builder.where('tasks.definition_id', '=', query.definitionID ?? ''),
    )
    .orderBy('tasks.updated_sequence', 'desc')
    .orderBy('tasks.task_id', 'desc')
    .$if(query.limit !== undefined, (builder) => builder.limit(query.limit ?? 0))
    .execute();

  if (rows.length === 0) {
    return [];
  }

  const waits = await db
    .selectFrom('task_messages')
    .select(['from_task', 'to_task'])
    .where('wait_state', '=', 'open')
    .orderBy('sent_sequence')
    .execute();

  const waitingOn = new Map(waits.map((wait) => [wait.from_task, wait.to_task]));

  const runRows = await db
    .selectFrom('task_runs')
    .select(['task_id', 'ended'])
    .where(
      'task_id',
      'in',
      rows.map((row) => row.task_id),
    )
    .orderBy('opened_sequence')
    .execute();

  const newestRunEnds = new Map(
    runRows.map((run) => [
      run.task_id,
      run.ended === null ? null : taskRunEndedCodec.decode(parseJSONObject(run.ended)).cause,
    ]),
  );

  const created = await readRecords(context.log, {
    afterSequence: 0,
    sequences: rows.map((row) => row.created_sequence),
    limit: rows.length,
  });

  const models = new Map([
    ...created.map((entry) => {
      const payload = taskCreatedCodec.decode(entry.record.payload);

      return [payload.taskID, payload.options?.model ?? null] as const;
    }),
    ...definitions.map((entry) => [entry.taskID, entry.version.model] as const),
  ]);

  return rows.flatMap((row) => {
    const profile = profiles.find((candidate) => candidate.taskID === row.task_id);
    const target = waitingOn.get(row.task_id);

    return profile === undefined
      ? []
      : [
          {
            id: row.task_id,
            updatedSequence: row.updated_sequence,
            name: profile.name,
            state: row.state,
            isPauseRequested: row.pause_requested === 1,
            brief: profile.brief,
            lastActivityAt: new Date(row.recorded_at),
            model: models.get(row.task_id) ?? null,
            wakeable: profile.wakeable,
            definitionID: row.definition_id,
            newestRunEnd: newestRunEnds.get(row.task_id) ?? null,
            ...(target === undefined ? {} : { waitingOn: target }),
          },
        ];
  });
}
