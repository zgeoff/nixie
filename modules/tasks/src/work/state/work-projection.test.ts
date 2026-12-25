import { expect, test } from 'bun:test';
import type { NewEvent } from '@heynixie/kernel';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import type { TasksTables } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { WORK_MIGRATIONS } from '../schema/work-migrations.ts';
import { buildMockDefinition } from '../test-utils/build-mock-definition.ts';
import type { TaskDefinition } from './stored-definition.ts';
import { WORK_PROJECTION } from './work-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: buildOwner<TasksTables>('tasks', WORK_MIGRATIONS),
    projection: WORK_PROJECTION,
    readRows: async (db) => [
      {
        tasks: await db.selectFrom('tasks_tasks').selectAll().orderBy('task_id').execute(),
        runs: await db.selectFrom('tasks_runs').selectAll().orderBy('run_id').execute(),
        skipped: await db.selectFrom('tasks_skipped').selectAll().orderBy('at_ms').execute(),
        waits: await db.selectFrom('tasks_waits').selectAll().orderBy('wait_id').execute(),
        asks: await db.selectFrom('tasks_asks').selectAll().orderBy('asked').execute(),
        kept: await db.selectFrom('tasks_kept').selectAll().orderBy('seq').execute(),
        ancestors: await db.selectFrom('tasks_ancestors').selectAll().orderBy('depth').execute(),
        pending: await db.selectFrom('tasks_pending').selectAll().execute(),
        changes: await db.selectFrom('tasks_changes').selectAll().orderBy('seq').execute(),
      },
    ],
  });

  const appendTo =
    (type: string) =>
    (kind: string, id: string, clear: NonNullable<NewEvent['clear']>, atMs: number) =>
      projection.append({ kind, subject: { type, id }, clear }, atMs);

  return {
    ...projection,
    appendTask: appendTo('tasks.task'),
    appendRun: appendTo('tasks.run'),
  };
}

test('it builds the same tasks and runs live and after a rebuild', async () => {
  const ctx = await setupTest();

  const created = await ctx.appendTask(
    TASK_KINDS.created,
    'task-1',
    { isOngoing: true, definition: { ...buildMockDefinition() }, startedBy: [] },
    1000,
  );

  const opened = await ctx.appendRun(
    TASK_KINDS.runOpened,
    'run-1',
    {
      taskID: 'task-1',
      threadID: 'thread-1',
      limits: { turns: 20, dollars: 2 },
      startedBy: { on: 'time.at', dueAtMs: 1900, isLate: false },
      isCardHeld: false,
    },
    2000,
  );

  await ctx.appendRun(TASK_KINDS.metered, 'run-1', { turns: 1, dollars: 0.5 }, 3000);
  await ctx.appendRun(TASK_KINDS.metered, 'run-1', { turns: 1, dollars: 1.5 }, 4000);
  await ctx.appendRun(TASK_KINDS.limitReached, 'run-1', { meter: 'dollars' }, 5000);

  await ctx.appendRun(
    TASK_KINDS.limitsRaised,
    'run-1',
    { limits: { turns: 20, dollars: 5 } },
    6000,
  );

  const replied = await ctx.appendTask(TASK_KINDS.replied, 'task-1', { runID: 'run-1' }, 7000);

  await ctx.appendTask(TASK_KINDS.reported, 'task-1', { replyID: replied.eventID }, 7000);
  await ctx.appendRun(TASK_KINDS.runEnded, 'run-1', { outcome: 'done' }, 8000);
  await ctx.appendTask(TASK_KINDS.waitBroken, 'task-1', { reason: 'missed' }, 9000);

  const ending = await ctx.appendTask(TASK_KINDS.ending, 'task-1', {}, 10_000);

  await ctx.appendTask(TASK_KINDS.ended, 'task-1', { state: 'ended' }, 11_000);
  await ctx.appendTask(TASK_KINDS.transcriptErased, 'task-1', { threadID: 'thread-1' }, 12_000);

  const rows = await ctx.readLiveAndRebuilt();

  const kept = {
    tasks: [
      {
        task_id: 'task-1',
        definition_event_id: created.eventID,
        definition: JSON.stringify(buildMockDefinition()),
        is_ongoing: 1 as const,
        thread_id: 'tasks/task-1',
        created_at_ms: 1000,
        ending_event_id: ending.eventID,
        state: 'ended' as const,
        ended_at_ms: 11_000,
        wait_break: 'missed' as const,
        reply_event_id: replied.eventID,
        card: 'none' as const,
        card_since_ms: 1000,
        started_by: null,
      },
    ],
    runs: [
      {
        run_id: 'run-1',
        task_id: 'task-1',
        thread_id: 'thread-1',
        definition_event_id: created.eventID,
        definition: JSON.stringify(buildMockDefinition()),
        state: 'done' as const,
        limit_turns: 20,
        limit_dollars: 5,
        used_turns: 2,
        used_dollars: 2,
        limit_meter: null,
        reply_event_id: replied.eventID,
        reply_seq: replied.seq,
        failure_event_id: null,
        opened_seq: opened.seq,
        opened_at_ms: 2000,
        ended_at_ms: 8000,
        last_active_at_ms: 8000,
        started_on: 'time.at',
        due_at_ms: 1900,
        is_late: 0 as const,
        has_unheard: 0 as const,
        is_card_held: 0 as const,
        is_unawaited: 0 as const,
        is_transcript_erased: 1 as const,
      },
    ],
    skipped: [],
    waits: [],
    asks: [],
    kept: [],
    ancestors: [],
    pending: [],
    changes: [
      {
        change_id: created.eventID,
        seq: created.seq,
        task_id: 'task-1',
        kind: 'scheduled' as const,
        actor_id: expect.any(String),
        at_ms: 1000,
        is_on_trigger: 0 as const,
        definition_event_id: created.eventID,
        before_event_id: null,
        before_definition: null,
        is_undone: 0 as const,
      },
    ],
  };

  expect(rows).toStrictEqual({ live: [kept], rebuilt: [kept] });
});

test('it keeps a forgotten task and its runs gone live and after a rebuild, and keeps another task', async () => {
  const ctx = await setupTest();

  const task = {
    isOngoing: false,
    definition: { ...buildMockDefinition() },
    startedBy: ['task-9'],
  };

  const run = {
    threadID: 'thread-1',
    limits: { turns: null, dollars: null },
    startedBy: null,
    isCardHeld: false,
  };

  await ctx.appendTask(TASK_KINDS.created, 'task-1', task, 1000);
  await ctx.appendRun(TASK_KINDS.runOpened, 'run-1', { ...run, taskID: 'task-1' }, 2000);
  await ctx.appendTask(TASK_KINDS.created, 'task-2', task, 3000);
  await ctx.appendRun(TASK_KINDS.runOpened, 'run-2', { ...run, taskID: 'task-2' }, 4000);

  // Each of these leaves a row that goes with the task.
  await ctx.appendRun(
    TASK_KINDS.asked,
    'run-1',
    { taskID: 'task-1', asked: 'task-2', messageKey: 'action-1' },
    4100,
  );

  await ctx.appendTask(TASK_KINDS.waitSet, 'task-1', { waitID: 'wait-1' }, 4200);
  await ctx.appendTask(TASK_KINDS.skipped, 'task-1', { waitID: 'wait-1', reason: 'held' }, 4300);

  await ctx.appendTask(
    TASK_KINDS.messageKept,
    'task-1',
    { from: null, by: 'user', threadID: null, actionID: 'action-1' },
    4400,
  );

  await ctx.appendTask(
    TASK_KINDS.changeWaits,
    'task-1',
    {
      fields: ['turns'],
      definition: { ...buildMockDefinition() },
      cause: [],
      undoes: null,
    },
    4500,
  );

  await ctx.erase({ subject: { type: 'tasks.task', id: 'task-1' } });

  const rows = await ctx.readLiveAndRebuilt();

  const pickIDs = (tables: (typeof rows.live)[number]) => ({
    tasks: tables.tasks.map((row) => row.task_id),
    runs: tables.runs.map((row) => row.run_id),
    others: [...tables.skipped, ...tables.waits, ...tables.asks, ...tables.kept, ...tables.pending]
      .length,
    ancestors: tables.ancestors.map((row) => row.task_id),
    changes: tables.changes.map((row) => row.task_id),
  });

  expect({ live: rows.live.map(pickIDs), rebuilt: rows.rebuilt.map(pickIDs) }).toStrictEqual({
    live: [
      { tasks: ['task-2'], runs: ['run-2'], others: 0, ancestors: ['task-2'], changes: ['task-2'] },
    ],
    rebuilt: [
      { tasks: ['task-2'], runs: ['run-2'], others: 0, ancestors: ['task-2'], changes: ['task-2'] },
    ],
  });
});

test('it keeps the changes of a task, and brings a stopped one back on a new thread, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const weekly: TaskDefinition = { ...buildMockDefinition(), startsOn: 'time.repeats' };

  const created = await ctx.appendTask(
    TASK_KINDS.created,
    'task-1',
    { isOngoing: true, definition: { ...weekly }, startedBy: [] },
    1000,
  );

  const changed = await ctx.appendTask(
    TASK_KINDS.changed,
    'task-1',
    { fields: ['report'], definition: { ...weekly, report: 'none' }, askedBy: null },
    2000,
  );

  await ctx.appendTask(TASK_KINDS.replied, 'task-1', { runID: 'run-1' }, 2500);

  const stopped = await ctx.appendTask(TASK_KINDS.ended, 'task-1', { state: 'stopped' }, 3000);

  await ctx.appendTask(
    TASK_KINDS.undone,
    'task-1',
    { changeID: stopped.eventID, isReopened: true, threadID: 'tasks/task-1/again' },
    4000,
  );

  const rows = await ctx.readLiveAndRebuilt();

  const pickKept = (tables: (typeof rows.live)[number]) => ({
    tasks: tables.tasks.map((row) => ({
      event: row.definition_event_id,
      state: row.state,
      thread: row.thread_id,
    })),
    changes: tables.changes.map((row) => ({
      id: row.change_id,
      kind: row.kind,
      event: row.definition_event_id,
      before: row.before_event_id,
      isUndone: row.is_undone,
    })),
  });

  const kept = {
    tasks: [{ event: changed.eventID, state: 'open' as const, thread: 'tasks/task-1/again' }],
    changes: [
      {
        id: created.eventID,
        kind: 'scheduled' as const,
        event: created.eventID,
        before: null,
        isUndone: 0 as const,
      },
      {
        id: changed.eventID,
        kind: 'changed' as const,
        event: changed.eventID,
        before: created.eventID,
        isUndone: 0 as const,
      },
      {
        id: stopped.eventID,
        kind: 'removed' as const,
        event: changed.eventID,
        before: changed.eventID,
        isUndone: 1 as const,
      },
    ],
  };

  expect({ live: rows.live.map(pickKept), rebuilt: rows.rebuilt.map(pickKept) }).toStrictEqual({
    live: [kept],
    rebuilt: [kept],
  });
});

test('it keeps the card of a task and a change that waits, and lets its held runs go, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const definition = { ...buildMockDefinition() };
  const limits = { turns: 5, dollars: null };

  await ctx.appendTask(
    TASK_KINDS.created,
    'task-1',
    { isOngoing: false, definition, startedBy: [] },
    1000,
  );

  await ctx.appendTask(TASK_KINDS.cardSet, 'task-1', { card: 'waiting' }, 2000);

  await ctx.appendRun(
    TASK_KINDS.runOpened,
    'run-1',
    { taskID: 'task-1', threadID: 'thread-1', limits, startedBy: null, isCardHeld: true },
    3000,
  );

  await ctx.appendTask(
    TASK_KINDS.changed,
    'task-1',
    { fields: ['turns'], definition, askedBy: null },
    4000,
  );

  const renewed = { taskID: 'task-1', limits: { turns: 9, dollars: null } };

  await ctx.appendRun(TASK_KINDS.runRenewed, 'run-1', renewed, 5000);
  await ctx.appendTask(TASK_KINDS.cardSet, 'task-1', { card: 'yes' }, 5000);

  const waits = { fields: ['places'], definition, cause: [], undoes: null };

  await ctx.appendTask(TASK_KINDS.changeWaits, 'task-1', waits, 6000);

  const second = await ctx.appendTask(
    TASK_KINDS.changeWaits,
    'task-1',
    { ...waits, fields: ['turns'] },
    7000,
  );

  const rows = await ctx.readLiveAndRebuilt();

  const pickCard = (tables: (typeof rows.live)[number]) => ({
    tasks: tables.tasks.map((row) => ({ card: row.card, sinceMs: row.card_since_ms })),
    runs: tables.runs.map((row) => ({ isHeld: row.is_card_held, turns: row.limit_turns })),
    pending: tables.pending,
  });

  const kept = {
    tasks: [{ card: 'yes' as const, sinceMs: 5000 }],
    runs: [{ isHeld: 0 as const, turns: 9 }],
    pending: [
      {
        task_id: 'task-1',
        event_id: second.eventID,
        fields: '["turns"]',
        definition: JSON.stringify(definition),
        cause: '[]',
        actor_id: expect.any(String),
        undoes: null,
        since_ms: 7000,
      },
    ],
  };

  expect({ live: rows.live.map(pickCard), rebuilt: rows.rebuilt.map(pickCard) }).toStrictEqual({
    live: [kept],
    rebuilt: [kept],
  });
});
