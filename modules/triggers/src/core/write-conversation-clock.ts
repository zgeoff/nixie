import type { Definitions, RecordInput } from '@heynixie/log/records';
import { modelTurnEndedCodec } from '@heynixie/models';
import { readInbox, writeInboxRecordsInTransaction } from '@heynixie/tasks/inbox';
import type { TasksTables } from '@heynixie/tasks/task';
import { conversationTaskID, readTaskGate } from '@heynixie/tasks/task';
import type { Transaction } from 'kysely';
import type { TriggerBatch, TriggerCoreContext } from '../types';

export async function writeConversationClock(
  tx: Transaction<unknown>,
  core: TriggerCoreContext,
  clock: NonNullable<TriggerBatch['conversationClock']>,
): Promise<boolean> {
  const db = tx.$extendTables<TasksTables>();

  const last = await db
    .selectFrom('tasks')
    .innerJoin('records', 'records.thread', 'tasks.task_id')
    .select('records.recorded_at')
    .where('task_id', '=', conversationTaskID)
    .where('state', '=', 'waiting')
    .where('pause_requested', '=', 0)
    .where('started_step_key', 'is', null)
    .whereRef('last_inbox_sequence', '<=', 'read_cursor')
    .where('kind', 'in', [modelTurnEndedCodec.kind, 'task.created'])
    .orderBy('sequence', 'desc')
    .limit(1)
    .executeTakeFirst();

  if (!isClockDue(last?.recorded_at, core.clock.now(), clock.intervalMs)) {
    return false;
  }

  const gate = await readTaskGate(tx, conversationTaskID);

  const inbox = gate.open
    ? await readInbox(
        { log: { ...core.log, writer: { ...core.log.writer, db: tx } } },
        conversationTaskID,
      )
    : null;

  const wake = pickClockWake(inbox?.length, core.definitions(), clock.zone);

  if (wake === null) {
    return false;
  }

  await writeInboxRecordsInTransaction(tx, core, [wake]);

  return true;
}

function isClockDue(lastMs: number | undefined, nowMs: number, intervalMs: number): boolean {
  return lastMs !== undefined && nowMs - lastMs >= intervalMs;
}

function pickClockWake(
  unread: number | undefined,
  definitions: Definitions,
  zone: string,
): RecordInput | null {
  return unread === 0
    ? { kind: 'conversation.clock', thread: conversationTaskID, definitions, payload: { zone } }
    : null;
}
