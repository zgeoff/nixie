import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '@heynixie/core';
import { stageImport } from '@heynixie/core/import';
import { manualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { scheduling, timers } from '@heynixie/scheduling';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { tasks } from '@heynixie/tasks';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { RuleCandidate, RuleCandidateOptions } from './pick-rule-candidate';
import { buildMockRuleNames } from './test-utils/build-mock-rule-names';
import { buildMockV1RuleSource } from './test-utils/build-mock-v1-rule-source';
import { buildMockV1TaskRow } from './test-utils/build-mock-v1-task-row';
import { buildMockV1TaskSource } from './test-utils/build-mock-v1-task-source';
import { buildMockV1TaskTriggerRow } from './test-utils/build-mock-v1-task-trigger-row';
import { buildMockV1VersionRow } from './test-utils/build-mock-v1-version-row';
import { seedV1TaskSource } from './test-utils/seed-v1-task-source';
import type { V1TaskSource } from './types';
import { v1Tasks } from './v1-tasks';

function setupTest(data: V1TaskSource, headAtMs: number) {
  const folder = mkdtempSync(join(tmpdir(), 'v1-tasks-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const v1Opened = openSqliteStore(join(folder, 'v1.db'));

  invariant(v1Opened.kind === 'opened', 'the v1 copy opens');

  onTestFinished(() => {
    v1Opened.store.close();
  });

  const source = seedV1TaskSource(v1Opened.store, data, headAtMs);
  const dataPath = join(folder, 'nixie.db');
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const ownerZone = 'UTC';

  // Only the features an imported job needs. No model runs, so the job's task never works.
  const buildFeatures = () => {
    const delegating = tasks({
      dispatchFor: () => () => Promise.resolve({ kind: 'done', value: [] }),
      deliver: () => ({ kind: 'accepted', receipt: 'main' }),
      eraseTranscript: () => {
        // no transcript in this test
      },
      tools: [],
      timers,
      ownerZone,
      readLastOwnerMessageAtMs: () => null,
    });

    return [delegating, scheduling({ handlers: { tasks: delegating.onDue } })] as const;
  };

  const actors = {
    ownerID: crypto.randomUUID(),
    assistantID: crypto.randomUUID(),
    systemID: 'system/history',
  };

  return {
    source,
    importer: v1Tasks({
      taskTools: ['notes_list', 'reminders_set'],
      ownerZone,
      toolRenames: {},
      rules: null,
    }),

    // Starts the imported store on the given clock, and lists every job as the owner sees it.
    startTasks: async (clock: ReturnType<typeof manualClock>) => {
      const running = await start(async (scope) => ({
        store: await scope.open('store', () => {
          const opened = openSqliteStore(dataPath);

          invariant(opened.kind === 'opened', 'the imported store opens');

          return opened.store;
        }),
        keyRing: openLocalKeyRing(rootKey),
        features: buildFeatures(),
        policy: { 'tasks.jobs': () => ({ kind: 'allow' }) },
        clock,
      }));

      invariant(running.kind === 'running', 'the store starts');
      onTestFinished(() => running.stop());

      const owner = running.actors().find((actor) => actor.role === 'owner');

      invariant(owner !== undefined, 'the import made the owner');

      return {
        idle: () => running.idle(),
        listJobs: () =>
          running.client(owner, ['tasks.jobs']).call('tasks.jobs', { include: 'all' }),
      };
    },

    actors,

    // Stages a fresh store the way the general importer does, then runs check, run and verify, and
    // reads who each staged job's schedule event names.
    importTasks: async (rules: RuleCandidateOptions | null) => {
      const opened = openSqliteStore(dataPath);

      invariant(opened.kind === 'opened', 'the target opens');

      onTestFinished(() => {
        opened.store.close();
      });

      const staged = stageImport({
        store: opened.store,
        keyRing: openLocalKeyRing(rootKey),
        features: buildFeatures(),
        clock: systemClock,
      });

      invariant(staged.kind === 'staged', 'the target stages');

      const target: StagedStore = {
        transaction: (work) => staged.transaction(work),
        eventIDOf: (sequence) => `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
        actors,
      };

      staged.transaction((sql) => {
        staged.actor(sql, { actorID: actors.ownerID, role: 'owner' });
        staged.actor(sql, { actorID: actors.assistantID, role: 'assistant' });
      });

      const importer = v1Tasks({
        taskTools: ['notes_list', 'reminders_set', 'time_now'],
        ownerZone,
        toolRenames: {},
        rules,
      });

      const refusals = await importer.check(source);
      const report = await importer.run(source, target);
      const mismatches = await importer.verify(source, target);

      const scheduledBy = staged.transaction((sql, log) =>
        log
          .read(sql, {})
          .filter((event) => event.kind === 'tasks.scheduled')
          .map((event) => event.actorID),
      );

      staged.activate({ sourceFingerprint: 'synthetic', counts: report.counts });
      opened.store.close();

      return { refusals, report, mismatches, scheduledBy };
    },
  };
}

test('it schedules an armed v1 task schedule as a job on the task it ran as, which fires at its next slot', async () => {
  const lastSlotMs = Date.parse('2026-12-16T07:30:00.000Z');

  const ctx = setupTest(
    buildMockV1TaskSource({
      tasks: [
        buildMockV1TaskRow({
          task_id: 'digest-1',
          definition_id: 'digest',
          state: 'waiting',
          read_cursor: 6,
        }),
      ],
      runs: [{ task_id: 'digest-1', ended_sequence: 6 }],
      versions: [
        buildMockV1VersionRow({
          form: '{"name":"Digest","brief":"Sum up the mail.","tools":["task.list","task.message","task.report","notes.list"]}',
        }),
      ],
      triggers: [buildMockV1TaskTriggerRow({ after: lastSlotMs })],
    }),
    Date.parse('2026-12-16T12:00:00.000Z'),
  );

  const imported = await ctx.importTasks(null);

  const clock = manualClock(Date.parse('2026-12-16T12:00:00.000Z'));

  const running = await ctx.startTasks(clock);
  const beforeSlot = await running.listJobs();

  clock.advance(20 * 60 * 60_000);

  await running.idle();

  const afterSlot = await running.listJobs();

  expect({ imported, beforeSlot, afterSlot }).toStrictEqual({
    imported: {
      refusals: [],
      scheduledBy: ['system/history'],
      report: {
        counts: {
          'tasks.jobs': 1,
          'tasks.jobsOnTheirTask': 1,
          'tasks.rulesCarried': 0,
          'tasks.rulesLeftOut': 0,
        },
        excluded: [
          {
            table: 'tasks',
            reason:
              "a scheduled task's row; its job keeps the task's ID, and its runs stay in imported history",
            rows: 1,
          },
          {
            table: 'task_runs',
            reason: "a task run's index row; the run stays in imported history",
            rows: 1,
          },
        ],
      },
      mismatches: [],
    },
    beforeSlot: {
      kind: 'done',
      value: [
        {
          jobID: expect.any(String),
          name: 'Digest',
          trigger: { schedule: { every: 'day', at: '07:30', zone: 'UTC', catchUp: 'once' } },
          tools: ['notes_list'],
          state: 'scheduled',
          nextFireAtMs: Date.parse('2026-12-17T07:30:00.000Z'),
          fires: 0,
          skips: 0,
          taskID: 'digest-1',
          createdAtMs: Date.parse('2026-12-16T12:00:00.000Z'),
        },
      ],
    },
    afterSlot: {
      kind: 'done',
      value: [
        expect.objectContaining({
          taskID: 'digest-1',
          nextFireAtMs: Date.parse('2026-12-18T07:30:00.000Z'),
          fires: 1,
        }),
      ],
    },
  });
});

test('it refuses a source whose task rows lack the columns it reads, before any write', async () => {
  const ctx = setupTest(buildMockV1TaskSource(), 0);
  const broken = { ...ctx.source, all: () => [{ wrong: 1 }] };

  const refusals = await ctx.importer.check(broken);

  expect(refusals).toStrictEqual([
    { code: 'source-damaged', detail: expect.stringContaining('task_id') },
  ]);
});

test('it refuses to run on a source that check refused', () => {
  const ctx = setupTest(
    buildMockV1TaskSource({ tasks: [buildMockV1TaskRow({ state: 'running' })] }),
    0,
  );

  expect(ctx.importTasks(null)).rejects.toThrowWithMessage(Error, /task-active/u);
});

test("it hands over the job's approved v1 rules as a candidate naming the staged job, which the assistant defined", async () => {
  const ctx = setupTest(
    buildMockV1TaskSource({
      tasks: [buildMockV1TaskRow({ task_id: 'seeds-1', definition_id: 'weekly-seed-check' })],
      versions: [buildMockV1VersionRow({ definition_id: 'weekly-seed-check' })],
      triggers: [buildMockV1TaskTriggerRow({ definition_id: 'weekly-seed-check' })],
      changes: [
        {
          change_id: 'change-seeds',
          definition_id: 'weekly-seed-check',
          operation: 'add',
          definition_hash: 'h1',
          caller: 'conversation',
          state: 'in_force',
        },
      ],
      rules: buildMockV1RuleSource([
        {
          id: 'task-rule0',
          outcome: 'allow',
          tools: ['task.message'],
          contexts: ['task'],
          tasks: ['weekly-seed-check'],
        },
        {
          id: 'task-rule1',
          outcome: 'allow',
          tools: ['time.now'],
          contexts: ['task'],
          tasks: ['weekly-seed-check'],
        },
      ]),
    }),
    Date.parse('2026-12-16T12:00:00.000Z'),
  );

  const kept: RuleCandidate[] = [];

  const imported = await ctx.importTasks({
    ...buildMockRuleNames(),
    parseRules: () => ({ problems: [], warnings: [] }),
    keep: (candidate) => {
      kept.push(candidate);
    },
  });

  const running = await ctx.startTasks(manualClock(Date.parse('2026-12-16T12:00:00.000Z')));
  const jobs = await running.listJobs();

  invariant(jobs.kind === 'done', 'the owner lists the jobs');

  const jobID = jobs.value[0]?.jobID ?? 'no job';

  expect({ imported, kept }).toStrictEqual({
    imported: {
      refusals: [],
      mismatches: [],
      scheduledBy: [ctx.actors.assistantID],
      report: expect.objectContaining({
        counts: expect.objectContaining({ 'tasks.rulesCarried': 1, 'tasks.rulesLeftOut': 1 }),
      }),
    },
    kept: [
      {
        text: expect.stringContaining(`tasks:\n    - ${jobID}\n`),
        carried: [{ id: 'task-rule1', attention: [] }],
        leftOut: [{ id: 'task-rule0', reason: expect.stringContaining('tasks.send') }],
      },
    ],
  });
});
