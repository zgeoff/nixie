import { parseJSONObject, readRecords } from '@heynixie/log/records';
import { isFinishedState } from '@heynixie/task-control';
import type { Transaction } from 'kysely';
import { taskRunOpenedCodec } from '../run/task-run-opened-codec';
import { taskCreatedCodec } from '../task/codec/task-created-codec';
import type { TasksContext, TasksTables } from '../types';

// The tasks that are not finished and whose tool list holds the tool, by its name or by
// `<server>.*`. A definition's task holds the tools of the version its open task run pinned, and a
// started task the tools it was started with. The caller holds the write transaction.
export async function readToolHolders(
  tx: Transaction<unknown>,
  context: Pick<TasksContext, 'log' | 'readDefinitionVersion'>,
  tool: string,
): Promise<readonly string[]> {
  const db = tx.$extendTables<TasksTables>();

  const rows = await db
    .selectFrom('tasks')
    .leftJoin('task_runs', (join) =>
      join
        .onRef('task_runs.task_id', '=', 'tasks.task_id')
        .on('task_runs.ended_sequence', 'is', null),
    )
    .select([
      'tasks.task_id as task_id',
      'tasks.state as state',
      'tasks.definition_id as definition_id',
      'tasks.created_sequence as created_sequence',
      'task_runs.opened as opened',
    ])
    .execute();

  const log = { ...context.log, writer: { ...context.log.writer, db: tx } };
  const holders: string[] = [];

  for (const row of rows.filter((candidate) => !isFinishedState(candidate.state))) {
    const run = row.opened === null ? null : taskRunOpenedCodec.decode(parseJSONObject(row.opened));

    const tools = await readTaskTools(context, {
      tx,
      log,
      run,
      isDefinitionTask: row.definition_id !== null,
      createdSequence: row.created_sequence,
    });

    if (tools.some((name) => isNamed(name, tool))) {
      holders.push(row.task_id);
    }
  }

  return holders;
}

interface TaskToolsRead {
  readonly tx: Transaction<unknown>;
  readonly log: TasksContext['log'];

  // the task's open task run, or null when it has none
  readonly run: ReturnType<typeof taskRunOpenedCodec.decode> | null;
  readonly isDefinitionTask: boolean;
  readonly createdSequence: number;
}

async function readTaskTools(
  context: Pick<TasksContext, 'readDefinitionVersion'>,
  read: TaskToolsRead,
): Promise<readonly string[]> {
  if (read.run !== null && read.run.definitionHash !== null) {
    const version = await context.readDefinitionVersion(read.tx, read.run.definitionHash);

    return version?.tools ?? [];
  }

  // a definition's task between task runs reads the version that its next task run pins
  return read.isDefinitionTask ? [] : readStartedTools(read.log, read.createdSequence);
}

async function readStartedTools(
  log: TasksContext['log'],
  createdSequence: number,
): Promise<readonly string[]> {
  const [created] = await readRecords(log, { afterSequence: 0, sequences: [createdSequence] });

  return created === undefined
    ? []
    : (taskCreatedCodec.decode(created.record.payload).options?.tools ?? []);
}

function isNamed(entry: string, tool: string): boolean {
  return entry === tool || (entry.endsWith('.*') && tool.startsWith(entry.slice(0, -1)));
}
