import { expect, test } from 'bun:test';
import type { NewEvent } from '@heynixie/kernel';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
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
    { isOngoing: true, definition: { ...buildMockDefinition() }, startedBy: null },
    1000,
  );

  const opened = await ctx.appendRun(
    TASK_KINDS.runOpened,
    'run-1',
    {
      taskID: 'task-1',
      threadID: 'thread-1',
      startedBy: { on: 'time.at', dueAtMs: 1900, isLate: false },
    },
    2000,
  );

  await ctx.appendRun(TASK_KINDS.metered, 'run-1', { turns: 1, dollars: 0.5 }, 3000);
  await ctx.appendRun(TASK_KINDS.metered, 'run-1', { turns: 1, dollars: null }, 4000);
  await ctx.appendRun(TASK_KINDS.metered, 'run-1', { turns: 1, dollars: 1.5 }, 5000);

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
        covered: null,
        is_ongoing: 1 as const,
        thread_id: 'tasks/task-1',
        created_at_ms: 1000,
        ending_event_id: ending.eventID,
        state: 'ended' as const,
        ended_at_ms: 11_000,
        wait_break: 'missed' as const,
        reply_event_id: replied.eventID,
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
        used_turns: 3,
        used_dollars: 2,
        unpriced: 1,
        reply_event_id: replied.eventID,
        report_event_id: replied.eventID,
        failure_event_id: null,
        opened_seq: opened.seq,
        opened_at_ms: 2000,
        ended_at_ms: 8000,
        last_active_at_ms: 8000,
        started_on: 'time.at',
        due_at_ms: 1900,
        is_late: 0 as const,
        has_unheard: 0 as const,
        is_transcript_erased: 1 as const,
      },
    ],
    skipped: [],
    waits: [],
    asks: [],
    kept: [],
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

test('it keeps the report of a run through its later replies, and none for another run, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const run = { taskID: 'task-1', threadID: 'thread-1', startedBy: null };

  await ctx.appendTask(
    TASK_KINDS.created,
    'task-1',
    { isOngoing: true, definition: { ...buildMockDefinition() }, startedBy: null },
    1000,
  );

  await ctx.appendRun(TASK_KINDS.runOpened, 'run-1', run, 2000);

  const first = await ctx.appendTask(TASK_KINDS.replied, 'task-1', { runID: 'run-1' }, 3000);

  await ctx.appendTask(TASK_KINDS.reported, 'task-1', { replyID: first.eventID }, 3000);

  const later = await ctx.appendTask(TASK_KINDS.replied, 'task-1', { runID: 'run-1' }, 4000);

  await ctx.appendRun(TASK_KINDS.runEnded, 'run-1', { outcome: 'failed' }, 5000);
  await ctx.appendRun(TASK_KINDS.runOpened, 'run-2', run, 6000);

  const unreported = await ctx.appendTask(TASK_KINDS.replied, 'task-1', { runID: 'run-2' }, 7000);
  const rows = await ctx.readLiveAndRebuilt();

  const pickReports = (tables: (typeof rows.live)[number]) =>
    tables.runs.map((row) => ({ reply: row.reply_event_id, report: row.report_event_id }));

  const kept = [
    { reply: later.eventID, report: first.eventID },
    { reply: unreported.eventID, report: null },
  ];

  expect({
    live: rows.live.map(pickReports),
    rebuilt: rows.rebuilt.map(pickReports),
  }).toStrictEqual({ live: [kept], rebuilt: [kept] });
});

test('it keeps a forgotten trigger after a wake until a new wait is set', async () => {
  const ctx = await setupTest();

  const task = { isOngoing: true, definition: { ...buildMockDefinition() }, startedBy: null };

  await ctx.appendTask(TASK_KINDS.created, 'task-1', task, 1000);
  await ctx.appendTask(TASK_KINDS.waitBroken, 'task-1', { reason: 'forgotten' }, 2000);
  await ctx.appendTask(TASK_KINDS.woken, 'task-1', {}, 3000);

  const before = await ctx.readLiveAndRebuilt();

  await ctx.appendTask(TASK_KINDS.waitSet, 'task-1', { waitID: 'wait-2' }, 4000);

  const after = await ctx.readLiveAndRebuilt();

  expect(
    [before.live, before.rebuilt, after.live, after.rebuilt].map(
      (rows) => rows[0]?.tasks[0]?.wait_break,
    ),
  ).toStrictEqual(['forgotten', 'forgotten', null, null]);
});

test('it keeps a forgotten task and its runs gone live and after a rebuild, and keeps another task', async () => {
  const ctx = await setupTest();

  const task = {
    isOngoing: false,
    definition: { ...buildMockDefinition() },
    startedBy: 'task-9',
  };

  const run = { threadID: 'thread-1', startedBy: null };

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

  await ctx.erase({ subject: { type: 'tasks.task', id: 'task-1' } });

  const rows = await ctx.readLiveAndRebuilt();

  const pickIDs = (tables: (typeof rows.live)[number]) => ({
    tasks: tables.tasks.map((row) => row.task_id),
    runs: tables.runs.map((row) => row.run_id),
    others: [...tables.skipped, ...tables.waits, ...tables.asks, ...tables.kept].length,
    changes: tables.changes.map((row) => row.task_id),
  });

  const kept = { tasks: ['task-2'], runs: ['run-2'], others: 0, changes: ['task-2'] };

  expect({ live: rows.live.map(pickIDs), rebuilt: rows.rebuilt.map(pickIDs) }).toStrictEqual({
    live: [kept],
    rebuilt: [kept],
  });
});

test('it keeps the changes of a task, and brings a stopped one back on a new thread, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const weekly: TaskDefinition = { ...buildMockDefinition(), startsOn: 'time.repeats' };

  const created = await ctx.appendTask(
    TASK_KINDS.created,
    'task-1',
    { isOngoing: true, definition: { ...weekly }, startedBy: null },
    1000,
  );

  const changed = await ctx.appendTask(
    TASK_KINDS.changed,
    'task-1',
    { fields: ['report'], definition: { ...weekly, report: 'none' }, covered: null },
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

test('it keeps what the rules of a task cover until the task comes back from a stop, live and after a rebuild', async () => {
  const ctx = await setupTest();

  const definition = { ...buildMockDefinition() };
  const created = { isOngoing: false, definition, startedBy: null };
  const changed = { fields: ['report'], definition, covered: definition };

  await ctx.appendTask(TASK_KINDS.created, 'task-1', created, 1000);
  await ctx.appendTask(TASK_KINDS.changed, 'task-1', changed, 2000);
  await ctx.appendTask(TASK_KINDS.created, 'task-2', created, 3000);
  await ctx.appendTask(TASK_KINDS.changed, 'task-2', changed, 4000);

  const stopped = await ctx.appendTask(TASK_KINDS.ended, 'task-2', { state: 'stopped' }, 5000);

  await ctx.appendTask(
    TASK_KINDS.undone,
    'task-2',
    { changeID: stopped.eventID, isReopened: true, threadID: null },
    6000,
  );

  const rows = await ctx.readLiveAndRebuilt();

  const pickCovered = (tables: (typeof rows.live)[number]) =>
    tables.tasks.map((row) => row.covered);

  const kept = [JSON.stringify(definition), null];

  expect({
    live: rows.live.map(pickCovered),
    rebuilt: rows.rebuilt.map(pickCovered),
  }).toStrictEqual({ live: [kept], rebuilt: [kept] });
});

test('it counts a historically erased task run’s turns exactly once live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.appendTask(
    TASK_KINDS.created,
    'task-1',
    { isOngoing: true, definition: { ...buildMockDefinition() }, startedBy: null },
    1000,
  );

  await ctx.appendRun(
    TASK_KINDS.runOpened,
    'run-1',
    { taskID: 'task-1', threadID: 'thread-1', startedBy: null },
    1100,
  );

  await ctx.appendRun(TASK_KINDS.metered, 'run-1', { turns: 1, dollars: 0.5 }, 1200);
  await ctx.erase({ subject: { type: 'tasks.run', id: 'run-1' } });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows.live).toMatchObject([
    { runs: [{ state: 'open', used_turns: 1, used_dollars: 0.5 }] },
  ]);

  expect(rows.rebuilt).toStrictEqual(rows.live);
});

test('it upgrades ended runs without guessing which transcripts to erase', async () => {
  const owner = buildOwner<TasksTables>('tasks', WORK_MIGRATIONS);

  const store = await createTestStore([{ name: 'tasks', migrations: WORK_MIGRATIONS.slice(0, 3) }]);

  await store.withWriteTransaction(async (tx) => {
    await owner
      .toTables(tx)
      .insertInto('tasks_runs')
      .values({
        run_id: 'run-1',
        task_id: 'task-1',
        thread_id: 'thread-1',
        definition_event_id: 'definition-1',
        definition: JSON.stringify(buildMockDefinition()),
        state: 'done',
        used_turns: 1,
        used_dollars: 0,
        unpriced: 0,
        reply_event_id: null,
        report_event_id: null,
        failure_event_id: null,
        opened_seq: 1,
        opened_at_ms: 1000,
        ended_at_ms: 2000,
        last_active_at_ms: 2000,
        started_on: null,
        due_at_ms: null,
        is_late: 0,
        has_unheard: 0,
        is_transcript_erased: 0,
      })
      .execute();
  });

  await store.runMigrations([owner], 3000);

  const rows = await store.withReadTransaction(async (tx) => {
    const db = owner.toTables(tx);

    return {
      pending: await db.selectFrom('tasks_transcript_cleanup').selectAll().execute(),
      runs: await db
        .selectFrom('tasks_runs')
        .select(['thread_id', 'is_transcript_erased'])
        .execute(),
    };
  });

  expect(rows).toStrictEqual({
    pending: [],
    runs: [{ thread_id: 'thread-1', is_transcript_erased: 0 }],
  });
});
