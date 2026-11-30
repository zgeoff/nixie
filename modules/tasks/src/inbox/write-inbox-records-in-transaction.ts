import type { LogRecord, RecordInput } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import { isFinishedState } from '@heynixie/task-control';
import type { Transaction } from 'kysely';
import type { TasksContext, TasksTables } from '../types';
import { isInboxRecord } from '../utils/is-inbox-record';

// The caller must hold the writer's write transaction, so its own rows and these records commit
// together.
export async function writeInboxRecordsInTransaction(
  tx: Transaction<unknown>,
  context: Pick<TasksContext, 'log'>,
  inputs: readonly RecordInput[],
): Promise<readonly LogRecord[]> {
  for (const input of inputs) {
    await requireInboxTarget(tx.$extendTables<TasksTables>(), input);
  }

  return writeRecordsInTransaction(tx, context.log, inputs);
}

async function requireInboxTarget(db: Transaction<TasksTables>, input: RecordInput): Promise<void> {
  if (
    !isInboxRecord({
      kind: input.kind,
      thread: input.thread ?? null,
      ...(input.payload ? { payload: input.payload } : {}),
    })
  ) {
    throw new Error(`a ${input.kind} record is not an inbox record`);
  }

  await requireTask(db, input.thread ?? '');
}

async function requireTask(db: Transaction<TasksTables>, taskID: string): Promise<void> {
  const row = await db
    .selectFrom('tasks')
    .select('state')
    .where('task_id', '=', taskID)
    .executeTakeFirst();

  if (row === undefined) {
    throw new Error(`no task has the ID ${taskID}`);
  }

  if (isFinishedState(row.state)) {
    throw new Error(`task ${taskID} is ${row.state} and takes no input`);
  }
}
