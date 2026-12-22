import { expect, test } from 'bun:test';
import { join } from 'node:path';
import type { NixieClient } from '@heynixie/contract';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import type { ProcessHandle } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';
import { readStoredThreads } from '../src/test-utils/recover/read-stored-threads.ts';
import { removeContainers } from '../src/test-utils/recover/remove-containers.ts';
import { startTurnModel } from '../src/test-utils/recover/start-turn-model.ts';
import { waitForKill } from '../src/test-utils/recover/wait-for-kill.ts';

async function setupTest() {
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
    createTask: (you: NixieClient) =>
      you.act('tasks.create', { name: 'Watering', brief: 'Water each bed.' }),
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
