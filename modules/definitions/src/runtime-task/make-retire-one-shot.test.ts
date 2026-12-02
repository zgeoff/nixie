import { expect, onTestFinished, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { writeStepCommit } from '@heynixie/tasks/runner';
import { buildTasksRunsTool } from '@heynixie/tasks/runs';
import { claimTask, writeTaskControl } from '@heynixie/tasks/task';
import { readTestTasks } from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import { buildScheduleSource } from '@heynixie/triggers/schedule';
import { deliverTriggerBatch } from '@heynixie/triggers/source';
import invariant from 'tiny-invariant';
import { makeReadDefinitionRunPolicy } from '../task/make-read-definition-run-policy';
import { readDefinitionVersion } from '../task/read-definition-version';
import { buildTestDefineInput } from '../test-utils/build-test-define-input';
import { readTestRuntimeTasks } from '../test-utils/read-test-runtime-tasks';
import { startTestDefinitions } from '../test-utils/start-test-definitions';
import { readDefinitionListings } from './read-definition-listings';
import { requestDefinitionChange } from './request-definition-change';

async function setupTest() {
  const ctx = await startTestDefinitions();

  const source = buildScheduleSource({
    db: ctx.writer.db,
    clock: ctx.clock,
    readZone: () => Promise.resolve('UTC'),
    readLastMessageAt: () => Promise.resolve(null),
  });

  const startSource = async () => {
    const controller = new AbortController();

    onTestFinished(async () => {
      controller.abort();

      await source.stop();
    });

    await source.start({
      cursor: null,
      deliver: (batch) => deliverTriggerBatch(ctx.core, 'schedule', batch),
      reportHealth: () => {},
      signal: controller.signal,
    });
  };

  const tasks = {
    ...ctx.tasks,
    readDefinitionVersion,
    readDefinitionRunPolicy: makeReadDefinitionRunPolicy({ turns: 25, dollars: 2 }),
  };

  const runs = buildTasksRunsTool(tasks, { directory: [] });

  return {
    ...ctx,
    tasks,
    startSource,
    readListedIDs: async () => {
      const listed = await readDefinitionListings(ctx.writer.db, {
        now: ctx.clock.now(),
        readZone: () => Promise.resolve('UTC'),
      });

      return listed.map((entry) => entry.definitionID);
    },
    readRuns: () =>
      runs.run(
        buildMockToolCall({ tool: 'task.list_runs', input: {} }),
        buildMockToolContext({ run: { thread: 'conversation' } }),
      ),
    readSettled: () => readRecords(ctx.log, { afterSequence: 0, kinds: ['definition.settled'] }),
  };
}

test('it settles a runtime one-shot as retired with one_shot_skipped when its task is held', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const defined = await requestDefinitionChange(ctx.context, {
    kind: 'define',
    input: buildTestDefineInput({
      name: 'Book the dentist',
      brief: 'Book the dentist.',
      trigger: { at: '2026-10-17T08:00:00Z' },
    }),
  });

  invariant(defined.status === 'changed');

  const [task] = await readTestTasks(ctx.writer);

  invariant(task);

  await writeTaskControl(ctx.tasks, { taskID: task.id, control: 'pause' });

  ctx.clock.advance(Date.parse('2026-10-17T08:01:00Z') - ctx.clock.now());

  await ctx.startSource();

  await waitForCondition(async () => {
    const found = await ctx.readSettled();

    return found.length === 1;
  });

  const settled = await ctx.readSettled();
  const rows = await readTestRuntimeTasks(ctx.writer);

  expect(settled.map((entry) => entry.record.payload)).toStrictEqual([
    {
      changeID: defined.changeID,
      definitionID: 'book-the-dentist',
      outcome: 'retired',
      cause: 'one_shot_skipped',
      hash: null,
    },
  ]);

  expect(rows.map((row) => [row.state, row.state_cause])).toStrictEqual([
    ['retired', 'one_shot_skipped'],
  ]);
});

test('it settles a runtime one-shot as retired with one_shot_fired when its task runs it', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  await requestDefinitionChange(ctx.context, {
    kind: 'define',
    input: buildTestDefineInput({
      name: 'Book the dentist',
      brief: 'Book the dentist.',
      trigger: { at: '2026-10-17T08:00:00Z' },
    }),
  });

  ctx.clock.advance(Date.parse('2026-10-17T08:01:00Z') - ctx.clock.now());

  await ctx.startSource();

  await waitForCondition(async () => {
    const found = await ctx.readSettled();

    return found.length === 1;
  });

  const settled = await ctx.readSettled();

  expect(settled.map((entry) => entry.record.payload['cause'])).toStrictEqual(['one_shot_fired']);
});

test('it settles nothing for a one-shot that the repo holds', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoTask(
    'book-the-dentist',
    'name: Book the dentist\nbrief: Book the dentist.\ntrigger:\n  at: "2026-10-17T08:00:00Z"\n',
  );

  await ctx.seed();

  ctx.clock.advance(Date.parse('2026-10-17T08:01:00Z') - ctx.clock.now());

  await ctx.startSource();

  await waitForCondition(async () => {
    const fired = await readRecords(ctx.log, { afterSequence: 0, kinds: ['trigger.fired'] });

    return fired.length === 1;
  });

  const settled = await ctx.readSettled();

  expect(settled).toStrictEqual([]);
});

test('it lists the ended run of a one-off after its definition left the definitions list, with its name and the source one-off', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  await requestDefinitionChange(ctx.context, {
    kind: 'define',
    input: buildTestDefineInput({
      name: 'Book the dentist',
      brief: 'Book the dentist.',
      trigger: { at: '2026-10-17T08:00:00Z' },
    }),
  });

  const before = await ctx.readListedIDs();

  ctx.clock.advance(Date.parse('2026-10-17T08:01:00Z') - ctx.clock.now());

  await ctx.startSource();

  await waitForCondition(async () => {
    const found = await ctx.readSettled();

    return found.length === 1;
  });

  const claim = await claimTask(ctx.tasks, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim, 'the fire is ready to claim');

  await writeStepCommit(ctx.tasks, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    run: { activity: 'worked', report: { summary: 'Booked the dentist for Tuesday.' } },
  });

  const after = await ctx.readListedIDs();
  const listed = await ctx.readRuns();

  expect({ before, after, listed }).toStrictEqual({
    before: ['book-the-dentist'],
    after: [],
    listed: {
      status: 'ok',
      result: {
        runs: [
          {
            run: expect.toBeString(),
            task: claim.lease.workID,
            name: 'Book the dentist',
            source: 'one-off',
            startedAt: expect.toBeString(),
            endedAt: expect.toBeString(),
            outcome: 'done',
            report: 'Booked the dentist for Tuesday.',
            isReportClipped: false,
          },
        ],
        nextCursor: null,
      },
    },
  });
});
