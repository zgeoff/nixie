import { expect, test } from 'bun:test';
import type { NewEvent } from '@heynixie/kernel';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import type { TasksTables } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { WORK_MIGRATIONS } from '../schema/work-migrations.ts';
import { WORK_PROJECTION } from './work-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: buildOwner<TasksTables>('tasks', WORK_MIGRATIONS),
    projection: WORK_PROJECTION,
    readRows: async (db) => [
      {
        tasks: await db.selectFrom('tasks_tasks').selectAll().orderBy('task_id').execute(),
        runs: await db.selectFrom('tasks_runs').selectAll().orderBy('run_id').execute(),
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
    {
      isOngoing: true,
      actions: [{ name: 'shed.dig', source: 'nixie' }],
      context: { persona: true, memory: false },
      limits: { turns: null, dollars: 2 },
    },
    1000,
  );

  const opened = await ctx.appendRun(
    TASK_KINDS.runOpened,
    'run-1',
    { taskID: 'task-1', threadID: 'thread-1', limits: { turns: 20, dollars: 2 } },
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
        created_event_id: created.eventID,
        is_ongoing: 1 as const,
        actions: '[{"name":"shed.dig","source":"nixie"}]',
        has_persona: 1 as const,
        has_memory: 0 as const,
        limit_turns: null,
        limit_dollars: 2,
        created_at_ms: 1000,
        ending_event_id: ending.eventID,
        state: 'ended' as const,
        ended_at_ms: 11_000,
        wait_break: 'missed' as const,
        reply_event_id: replied.eventID,
      },
    ],
    runs: [
      {
        run_id: 'run-1',
        task_id: 'task-1',
        thread_id: 'thread-1',
        state: 'done' as const,
        limit_turns: 20,
        limit_dollars: 5,
        used_turns: 2,
        used_dollars: 2,
        limit_meter: null,
        reply_event_id: replied.eventID,
        opened_seq: opened.seq,
        is_transcript_erased: 1 as const,
      },
    ],
  };

  expect(rows).toStrictEqual({ live: [kept], rebuilt: [kept] });
});

test('it keeps a forgotten task and its runs gone live and after a rebuild, and keeps another task', async () => {
  const ctx = await setupTest();

  const task = {
    isOngoing: false,
    actions: null,
    context: { persona: false, memory: false },
    limits: { turns: null, dollars: null },
  };

  const run = { threadID: 'thread-1', limits: { turns: null, dollars: null } };

  await ctx.appendTask(TASK_KINDS.created, 'task-1', task, 1000);
  await ctx.appendRun(TASK_KINDS.runOpened, 'run-1', { ...run, taskID: 'task-1' }, 2000);
  await ctx.appendTask(TASK_KINDS.created, 'task-2', task, 3000);
  await ctx.appendRun(TASK_KINDS.runOpened, 'run-2', { ...run, taskID: 'task-2' }, 4000);
  await ctx.erase({ subject: { type: 'tasks.task', id: 'task-1' } });

  const rows = await ctx.readLiveAndRebuilt();

  const pickIDs = (tables: (typeof rows.live)[number]) => ({
    tasks: tables.tasks.map((row) => row.task_id),
    runs: tables.runs.map((row) => row.run_id),
  });

  expect({ live: rows.live.map(pickIDs), rebuilt: rows.rebuilt.map(pickIDs) }).toStrictEqual({
    live: [{ tasks: ['task-2'], runs: ['run-2'] }],
    rebuilt: [{ tasks: ['task-2'], runs: ['run-2'] }],
  });
});
