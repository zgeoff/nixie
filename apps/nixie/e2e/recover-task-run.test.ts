import { expect, test } from 'bun:test';
import { join } from 'node:path';
import type { NixieClient } from '@heynixie/contract';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import type { ProcessHandle } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';
import { startNixieHost } from '../src/start/start-nixie-host.ts';
import { systemIDs } from '../src/start/system-ids.ts';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';
import { readStoredThreads } from '../src/test-utils/recover/read-stored-threads.ts';
import { removeContainers } from '../src/test-utils/recover/remove-containers.ts';
import { startTurnModel } from '../src/test-utils/recover/start-turn-model.ts';
import { waitForKill } from '../src/test-utils/recover/wait-for-kill.ts';

async function setupTest() {
  const dayMs = 86_400_000;
  const folder = createTempDir('recover-task').path;

  const model = await startTurnModel(
    folder,
    { name: 'code_run', input: { language: 'bash', program: 'echo watered' } },
    'The beds are watered.',

    // only the task reads its brief, so the conversation that hears the report runs no code
    { callsFor: 'Water each bed.' },
  );

  const nixie = await createFaultNixie(folder, { ...model.env, NIXIE_CODE_IMAGE: TEST_IMAGE });

  const started: ProcessHandle[] = [];

  registerTestCleanup(() =>
    removeContainers(
      started
        .flatMap((process) => [...process.output().matchAll(/^making sandbox (?<id>\S+)$/gmu)])
        .map((match) => `nixie-sandboxes-${match.groups?.['id'] ?? ''}`),
    ),
  );

  return {
    nixie,

    // How many times any nixie of this test ran the task's program, in whichever sandbox.
    countProgramRuns: () =>
      started.flatMap((process) => [
        ...process.output().matchAll(/^sandbox \S+ runs .*\/opt\/nixie\/main\.sh$/gmu),
      ]).length,
    start: async (faultPoint: string | null) => {
      const process = await nixie.start(faultPoint);

      started.push(process);

      return process;
    },

    // Creates a task that repeats each day, on a clock two days behind, and pauses nixie. So the
    // task is overdue when a later nixie starts, and waits for that nixie to resume.
    writeOverdueTask: async () => {
      const opened = await startNixieHost(
        {
          dataPath: join(folder, 'nixie.db'),
          rootKeyPath: join(folder, 'root.key'),
          homeZone: 'UTC',
        },
        {
          clock: { ...systemClock, now: () => systemClock.now() - 2 * dayMs },
          ids: systemIDs,
          log: throwHookFailure,
        },
      );

      invariant(opened.kind === 'started', `the start was refused: ${JSON.stringify(opened)}`);
      registerTestCleanup(() => opened.nixie.stop({ graceMs: 0 }));

      // Six hours ago, so the overdue time is less than half a day late and still comes, and no time
      // of the task comes while the test runs.
      const at = new Date(systemClock.now() - dayMs / 4).toISOString().slice(11, 16);

      const created = await opened.nixie.you.act('tasks.create', {
        name: 'Gutters',
        brief: 'Check the gutters.',
        actions: [],
        report: 'wake',
        when: {
          on: 'time.repeats',
          match: { schedule: { repeat: { frequency: 'daily', at: [at] } } },
        },
      });

      const paused = await opened.nixie.you.act('kernel.pause', {});

      await opened.nixie.stop({ graceMs: 0 });

      invariant(created.kind === 'done', `the task was not created: ${JSON.stringify(created)}`);
      invariant(paused.kind === 'done', `nixie did not pause: ${JSON.stringify(paused)}`);
    },
    resume: (you: NixieClient) => you.act('kernel.resume', {}),
    readNextAtMs: async (you: NixieClient) => {
      const listed = await you.act('tasks.list', {});

      invariant(listed.kind === 'done', `nixie listed no tasks: ${JSON.stringify(listed)}`);

      return listed.value.tasks.map((task) => task.nextAtMs);
    },
    createTask: (you: NixieClient) =>
      you.act('tasks.create', { name: 'Watering', brief: 'Water each bed.' }),
    createOngoing: async (you: NixieClient) => {
      const created = await you.act('tasks.create', {
        name: 'Gutters',
        brief: 'Check the gutters.',
        ongoing: true,
        actions: [],
      });

      invariant(created.kind === 'done', `the task was not created: ${JSON.stringify(created)}`);

      return created.value.taskID;
    },
    readTaskStates: async (you: NixieClient) => {
      const listed = await you.act('tasks.list', { include: 'all' });

      invariant(listed.kind === 'done', `nixie listed no tasks: ${JSON.stringify(listed)}`);

      return listed.value.tasks.map((task) => task.state);
    },
    readTaskThreads: () => readStoredThreads(join(folder, 'nixie.db'), 'tasks'),

    // Waits until the conversation has heard the task and answered, then reads it and the task.
    readReported: async (you: NixieClient) => {
      const texts = await waitFor(
        async () => {
          const read = await you.act('conversation.read', {});

          invariant(read.kind === 'done' && read.value.length > 1, JSON.stringify(read));

          return read.value.map((message) => (message.state === 'present' ? message.text : null));
        },
        { timeoutMs: 10_000, label: 'an answer to the report' },
      );

      const listed = await you.act('tasks.list', { include: 'all' });

      invariant(listed.kind === 'done', `nixie listed no tasks: ${JSON.stringify(listed)}`);

      return { texts, tasks: listed.value.tasks.map((task) => [task.name, task.state]) };
    },
  };
}

test.each([
  {
    moment: 'before the program is kept as run',
    faultPoint: 'before-commit:code.ran',
    atKill: { state: 'open', isStepping: true },
  },
  {
    moment: 'before the task hears that it ran',
    faultPoint: 'after-commit:code.ran',
    atKill: { state: 'open', isStepping: true },
  },
  {
    moment: 'before the commit of the report',
    faultPoint: 'before-commit:agent.turn-ended',
    atKill: { state: 'open', isStepping: true },
  },
  {
    moment: 'after the commit of the report',
    faultPoint: 'after-commit:agent.turn-ended',
    atKill: { state: 'ended', isStepping: false },
  },
])(
  'it goes on in the same thread of a task killed $moment, runs its program once and reports once',
  async (row) => {
    const ctx = await setupTest();

    await using first = await ctx.start(row.faultPoint);

    const token = await ctx.nixie.enrol(first);

    // the kill can cut the create too, and its own failure names the fault point
    const creating = Promise.allSettled([ctx.createTask(ctx.nixie.connect(first, token))]);

    await waitForKill(first, row.faultPoint);
    await creating;

    const atKill = await ctx.readTaskThreads();

    await using second = await ctx.start(null);

    const reported = await ctx.readReported(ctx.nixie.connect(second, token));

    await second.stop('SIGTERM');

    const after = await ctx.readTaskThreads();

    expect({ atKill, reported, programRuns: ctx.countProgramRuns() }).toStrictEqual({
      atKill: [
        {
          threadID: after[0]?.threadID ?? '',
          ...row.atKill,

          // what the task had asked its model is on disk, and the next nixie adds to it
          records: after[0]?.records.slice(0, atKill[0]?.records.length) ?? [],
        },
      ],
      reported: {
        texts: [
          'Report from the task "Watering":\n\nThe beds are watered.',
          'The beds are watered.',
        ],
        tasks: [['Watering', 'done']],
      },
      programRuns: 1,
    });

    expect(after).toHaveLength(1);
  },
);

test('it leaves a task as it was after a kill before the commit of its stop, and stops it once when you press again', async () => {
  const ctx = await setupTest();

  const faultPoint = 'before-commit:tasks.ended';

  await using first = await ctx.start(faultPoint);

  const token = await ctx.nixie.enrol(first);

  const beforeKill = ctx.nixie.connect(first, token);

  const taskID = await ctx.createOngoing(beforeKill);

  // the kill cuts the stop, and its own failure names the fault point
  const stopping = Promise.allSettled([
    beforeKill.act('tasks.stop', { taskID }, { clientActionID: 'stop-gutters' }),
  ]);

  await waitForKill(first, faultPoint);
  await stopping;

  const atKill = await ctx.readTaskThreads();

  await using second = await ctx.start(null);

  const you = ctx.nixie.connect(second, token);

  const statesAfterKill = await ctx.readTaskStates(you);
  const stopped = await you.act('tasks.stop', { taskID }, { clientActionID: 'stop-gutters' });
  const repeated = await you.act('tasks.stop', { taskID }, { clientActionID: 'stop-gutters' });
  const another = await you.act('tasks.stop', { taskID });
  const statesAfterStop = await ctx.readTaskStates(you);

  await second.stop('SIGTERM');

  const after = await ctx.readTaskThreads();

  expect({
    threads: [atKill.map((thread) => thread.state), after.map((thread) => thread.state)],
    statesAfterKill,
    statesAfterStop,
    stopped,
    another,
  }).toStrictEqual({
    threads: [['open'], ['ended']],
    statesAfterKill: ['waiting'],
    statesAfterStop: ['stopped'],
    stopped: expect.objectContaining({ kind: 'done', value: { kind: 'stopped' } }),
    another: expect.objectContaining({ kind: 'refused' }),
  });

  expect(repeated).toStrictEqual(stopped);
});

test('it starts a repeating task once, and keeps its next time, after a kill before the commit of its start', async () => {
  const ctx = await setupTest();

  await ctx.writeOverdueTask();

  const faultPoint = 'before-commit:tasks.run-opened';

  await using first = await ctx.start(faultPoint);

  const token = await ctx.nixie.enrol(first);

  // the kill can cut the resume too, and its own failure names the fault point
  const resuming = Promise.allSettled([ctx.resume(ctx.nixie.connect(first, token))]);

  await waitForKill(first, faultPoint);
  await resuming;

  const atKill = await ctx.readTaskThreads();

  await using second = await ctx.start(null);

  const you = ctx.nixie.connect(second, token);

  const reported = await ctx.readReported(you);
  const nextAtMs = await ctx.readNextAtMs(you);

  const readAtMs = Date.now();

  await second.stop('SIGTERM');

  const after = await ctx.readTaskThreads();

  expect({ atKill, reported, nextAtMs }).toStrictEqual({
    atKill: [],
    reported: {
      texts: ['Report from the task "Gutters":\n\nThe beds are watered.', 'The beds are watered.'],
      tasks: [['Gutters', 'waiting']],
    },
    nextAtMs: [expect.toBeWithin(readAtMs, readAtMs + 86_400_000)],
  });

  expect(after).toHaveLength(1);
});
