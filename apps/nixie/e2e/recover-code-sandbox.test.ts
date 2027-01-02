import { expect, test } from 'bun:test';
import type { NixieClient } from '@heynixie/contract';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { run } from '@zgeoff/testing/process';
import type { ProcessHandle } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';
import { postTestMessage } from '../src/test-utils/post-test-message.ts';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';
import { readAnsweredTurn } from '../src/test-utils/recover/read-answered-turn.ts';
import { removeContainers } from '../src/test-utils/recover/remove-containers.ts';
import { startTurnModel } from '../src/test-utils/recover/start-turn-model.ts';
import { waitForKill } from '../src/test-utils/recover/wait-for-kill.ts';

async function setupTest(program: string) {
  const folder = createTempDir('recover-sandbox').path;

  const model = await startTurnModel(
    folder,
    { name: 'code_run', input: { language: 'bash', program } },
    'The beds are watered.',
  );

  const nixie = await createFaultNixie(folder, { ...model.env, NIXIE_CODE_IMAGE: TEST_IMAGE });

  const started: ProcessHandle[] = [];

  // The container of each sandbox that any nixie of this test made, in order.
  const listContainers = () =>
    started
      .flatMap((process) => [...process.output().matchAll(/^making sandbox (?<id>\S+)$/gmu)])
      .map((match) => `nixie-sandboxes-${match.groups?.['id'] ?? ''}`);

  registerTestCleanup(() => removeContainers(listContainers()));

  return {
    model,
    nixie,
    listContainers,

    // How many times any nixie of this test ran the program, in whichever sandbox.
    countProgramRuns: () =>
      started.flatMap((process) => [
        ...process.output().matchAll(/^sandbox \S+ runs .*\/opt\/nixie\/main\.sh$/gmu),
      ]).length,
    start: async (faultPoint: string | null) => {
      const process = await nixie.start(faultPoint);

      started.push(process);

      return process;
    },
    post: (you: NixieClient) => postTestMessage(you, { message: 'Water the beds.' }),

    // How each code run ended, as nixie's record of its actions holds it.
    readRunResults: async (you: NixieClient) => {
      const activity = await you.act('kernel.activity', {});

      invariant(activity.kind === 'done', `nixie read no activity: ${JSON.stringify(activity)}`);

      return activity.value.records
        .filter((record) => record.operation === 'code.run')
        .map((record) => record.result);
    },

    // What Docker says runs in the first container, or an error once it is gone.
    readRunning: async () => {
      const top = await run(['docker', 'top', listContainers()[0] ?? 'none-made']);

      return top.stdout + top.stderr;
    },
  };
}

test('it removes the sandbox that a kill left running, and never runs the program again', async () => {
  const ctx = await setupTest('sleep 60; echo watered');

  await using first = await ctx.start(null);

  const token = await ctx.nixie.enrol(first);

  await ctx.post(ctx.nixie.connect(first, token));

  await waitFor(
    async () => {
      const running = await ctx.readRunning();

      expect(running).toInclude('sleep 60');
    },
    { timeoutMs: 10_000 },
  );

  const exitCode = await first.stop('SIGKILL');
  const runningAfterKill = await ctx.readRunning();

  expect(exitCode).toBe(137);
  expect(runningAfterKill).toInclude('sleep 60');

  await using second = await ctx.start(null);

  const turn = await readAnsweredTurn(ctx.nixie.connect(second, token));

  expect(turn).toStrictEqual({
    texts: ['Water the beds.', 'The beds are watered.'],
    toolUses: ['done', 'unknown'],
  });

  await waitFor(async () => {
    const running = await ctx.readRunning();

    expect(running).toMatch(/no such container/iu);
  });

  expect(ctx.countProgramRuns()).toBe(1);
  expect(ctx.listContainers()).toHaveLength(1);
  expect(ctx.model.requests).toHaveLength(3);
});

// The event exists only once the program has ended, so its work ran before either kill.
test.each([
  { faultPoint: 'before-commit:code.ran', call: 'unknown', result: 'failed' },
  { faultPoint: 'after-commit:code.ran', call: 'done', result: 'done' },
])('it never runs a finished program again after a kill at $faultPoint', async (row) => {
  const ctx = await setupTest('echo watered');

  await using first = await ctx.start(row.faultPoint);

  const token = await ctx.nixie.enrol(first);

  // the kill can cut the post too, and its own failure names the fault point
  const posting = Promise.allSettled([ctx.post(ctx.nixie.connect(first, token))]);

  await waitForKill(first, row.faultPoint);
  await posting;

  await using second = await ctx.start(null);

  const you = ctx.nixie.connect(second, token);

  const turn = await readAnsweredTurn(you);
  const results = await ctx.readRunResults(you);

  expect({ ...turn, results }).toStrictEqual({
    texts: ['Water the beds.', 'The beds are watered.'],
    toolUses: ['done', row.call],
    results: [row.result],
  });

  expect(ctx.countProgramRuns()).toBe(1);
  expect(ctx.listContainers()).toHaveLength(1);
  expect(ctx.model.requests).toHaveLength(3);
});
