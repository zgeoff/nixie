import type { EnvelopeRecord, Projection } from '@heynixie/log/records';
import type { ControlledFields } from '@heynixie/task-control';
import { buildControlledFields } from '@heynixie/task-control';
import type { Transaction, UpdateObject } from 'kysely';
import { match } from 'ts-pattern';
import type { TasksTables } from '../../types';
import { isInboxRecord } from '../../utils/is-inbox-record';
import { isWakingRecord } from '../../utils/is-waking-record';
import type { TaskRecord } from '../record/parse-task-record';
import { parseTaskRecord } from '../record/parse-task-record';
import { readSettlementWaits } from '../wait/read-settlement-waits';

export const tasksProjection: Projection = {
  table: 'tasks',
  keyColumn: 'task_id',
  fold: async (tx, record) => {
    const db = tx.$extendTables<TasksTables>();

    if (record.kind === 'log_reset' && record.thread !== null) {
      return updateResetCursor(db, record.thread, record.sequence);
    }

    const woken = record.kind === 'proposals.settled' ? await updateWaitWakes(tx, record) : [];

    if (isInboxRecord(record) && record.thread !== null) {
      return isWakingRecord(record)
        ? [...woken, ...(await updateInbox(db, record.thread, record.sequence))]
        : woken;
    }

    if (woken.length > 0) {
      return woken;
    }

    const parsed = parseTaskRecord(record);

    if (parsed === null || parsed.kind === 'timer.fired' || parsed.kind === 'task.mark_set') {
      return [];
    }

    await applyTaskRecord(db, parsed, record);

    return [parsed.taskID];
  },
};

async function updateResetCursor(
  db: Transaction<TasksTables>,
  taskID: string,
  sequence: number,
): Promise<readonly string[]> {
  const row = await db
    .updateTable('tasks')
    .set({ read_cursor: sequence, updated_sequence: sequence })
    .where('task_id', '=', taskID)
    .returning('task_id')
    .executeTakeFirst();

  return row === undefined ? [] : [taskID];
}

// A settlement can land on another thread or outside the inbox, so the close of a wait wakes its
// task here, through the open waits it closes.
async function updateWaitWakes(
  tx: Transaction<unknown>,
  record: EnvelopeRecord,
): Promise<readonly string[]> {
  const waits = await readSettlementWaits(tx, record);

  const taskIDs = [...new Set(waits.filter((wait) => wait.wakes).map((wait) => wait.taskID))];

  if (taskIDs.length === 0) {
    return [];
  }

  const woken = await tx
    .$extendTables<TasksTables>()
    .updateTable('tasks')
    .set({ state: 'ready', updated_sequence: record.sequence })
    .where('task_id', 'in', taskIDs)
    .where('state', '=', 'waiting')
    .returning('task_id')
    .execute();

  return woken.map((row) => row.task_id);
}

async function updateInbox(
  db: Transaction<TasksTables>,
  taskID: string,
  sequence: number,
): Promise<readonly string[]> {
  const row = await db
    .updateTable('tasks')
    .set({ last_inbox_sequence: sequence, updated_sequence: sequence })
    .where('task_id', '=', taskID)
    .returning('task_id')
    .executeTakeFirst();

  await db
    .updateTable('tasks')
    .set({ state: 'ready' })
    .where('task_id', '=', taskID)
    .where('state', '=', 'waiting')
    .execute();

  await db
    .updateTable('tasks')
    .set({ claimable_at: 0 })
    .where('task_id', '=', taskID)
    .where('is_conversation', '=', 1)
    .execute();

  return row === undefined ? [] : [taskID];
}

type TaskRowRecord = Exclude<
  TaskRecord,
  { readonly kind: 'timer.fired' } | { readonly kind: 'task.mark_set' }
>;

async function applyTaskRecord(
  db: Transaction<TasksTables>,
  parsed: TaskRowRecord,
  record: EnvelopeRecord,
): Promise<void> {
  if (parsed.kind === 'task.created') {
    await db
      .insertInto('tasks')
      .values({
        task_id: parsed.taskID,
        is_conversation: parsed.isConversation ? 1 : 0,
        state: parsed.state,
        read_cursor: 0,
        last_inbox_sequence: 0,
        committed_steps: 0,
        started_step_key: null,
        step_errors: 0,
        claimable_at: 0,
        session_boundary: null,
        step_hop: 0,
        started_by: parsed.startedBy ?? null,
        start_step: parsed.startStep ?? null,
        definition_id: null,
        definition_hash: null,
        pause_requested: 0,
        resume_state: null,
        created_sequence: record.sequence,
        updated_sequence: record.sequence,
      })
      .execute();

    return;
  }

  await db
    .updateTable('tasks')
    .set({ updated_sequence: record.sequence, ...buildTaskUpdate(parsed) })
    .where('task_id', '=', parsed.taskID)
    .execute();
}

type TaskUpdate = UpdateObject<TasksTables, 'tasks'>;

function buildTaskUpdate(
  parsed: Exclude<TaskRowRecord, { readonly kind: 'task.created' }>,
): TaskUpdate {
  return match(parsed)
    .returnType<TaskUpdate>()
    .with({ kind: 'task.step_started' }, (started) => ({
      state: 'running',
      started_step_key: started.stepKey,
      ...(started.hop === undefined ? {} : { step_hop: started.hop }),
    }))
    .with({ kind: 'task.step_committed' }, (committed) => ({
      state: committed.nextState,
      read_cursor: committed.readCursor,
      committed_steps: (expressionBuilder) => expressionBuilder('committed_steps', '+', 1),
      started_step_key: null,
      step_errors: 0,
      session_boundary: committed.sessionBoundary,
      pause_requested: 0,
    }))
    .with({ kind: 'task.definition_set' }, (set) => ({
      definition_id: set.definitionID,
      definition_hash: set.definitionHash,
    }))
    .with({ kind: 'task.step_interrupted' }, () => ({ started_step_key: null }))
    .with({ kind: 'task.step_errored' }, (errored) => ({
      state: errored.nextState,
      started_step_key: null,
      step_errors: errored.errors,
      claimable_at: errored.claimableAt,
      pause_requested: 0,
    }))
    .with({ kind: 'task.revived' }, () => ({ state: 'ready', step_errors: 0, claimable_at: 0 }))
    .with({ kind: 'task.lease_expired' }, () => ({ state: 'ready', pause_requested: 0 }))
    .with(
      { kind: 'task.pause_requested' },
      { kind: 'task.paused' },
      { kind: 'task.resumed' },
      { kind: 'task.interrupted' },
      (control) => toControlledColumns(buildControlledFields(control)),
    )
    .with({ kind: 'task.stopped' }, { kind: 'task.closed' }, (control) => ({
      ...toControlledColumns(buildControlledFields(control)),
      started_step_key: null,
    }))
    .with({ kind: 'task.restarted' }, (restarted) => ({
      ...toControlledColumns(buildControlledFields(restarted)),
      step_errors: 0,
      claimable_at: 0,
    }))
    .exhaustive();
}

function toControlledColumns(fields: ControlledFields): TaskUpdate {
  return {
    ...(fields.state === undefined ? {} : { state: fields.state }),
    ...(fields.isPauseRequested === undefined
      ? {}
      : { pause_requested: fields.isPauseRequested ? 1 : 0 }),
    ...(fields.resumeState === undefined ? {} : { resume_state: fields.resumeState }),
  };
}
