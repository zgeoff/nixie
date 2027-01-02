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
import { removeContainers } from '../src/test-utils/recover/remove-containers.ts';
import { startTurnModel } from '../src/test-utils/recover/start-turn-model.ts';
import { waitForKill } from '../src/test-utils/recover/wait-for-kill.ts';

async function setupTest() {
  const folder = createTempDir('recover-thread').path;

  const model = await startTurnModel(
    folder,
    { name: 'code_run', input: { language: 'bash', program: 'echo watered' } },
    'The beds are watered.',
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
    folder,
    nixie,
    countProgramRuns: () =>
      started.flatMap((process) => [
        ...process.output().matchAll(/^sandbox \S+ runs .*\/opt\/nixie\/main\.sh$/gmu),
      ]).length,
    start: async (faultPoint: string | null) => {
      const process = await nixie.start(faultPoint);

      started.push(process);

      return process;
    },
    readThreads: async (you: NixieClient, subject: string) => {
      const found = await you.act('conversation.find', { query: subject });

      invariant(found.kind === 'done', JSON.stringify(found));

      return found.value.items;
    },
    readHistory: async (you: NixieClient, threadID: string) => {
      const history = await you.act('conversation.read-thread', { threadID });

      invariant(history.kind === 'done', JSON.stringify(history));

      return history.value.messages;
    },
    listSchedules: async (you: NixieClient) => {
      const schedules = await you.act('conversation.list-schedules', {});

      invariant(schedules.kind === 'done', JSON.stringify(schedules));

      return schedules.value.items;
    },
  };
}

test.each([
  { moment: 'before recording the program result', faultPoint: 'before-commit:code.ran' },
  { moment: 'after recording the program result', faultPoint: 'after-commit:code.ran' },
  { moment: 'before committing the reply', faultPoint: 'before-commit:agent.turn-ended' },
  { moment: 'after committing the reply', faultPoint: 'after-commit:agent.turn-ended' },
])('it runs the program once and answers in the same thread after a kill $moment', async (row) => {
  const ctx = await setupTest();

  const message = 'Watering\nWater each bed.';
  const answer = 'The beds are watered.';

  await using first = await ctx.start(row.faultPoint);

  const token = await ctx.nixie.enrol(first);

  const creating = Promise.allSettled([
    ctx.nixie.connect(first, token).act('conversation.create-thread', { message }),
  ]);

  await waitForKill(first, row.faultPoint);
  await creating;

  await using second = await ctx.start(null);

  const you = ctx.nixie.connect(second, token);

  const threads = await ctx.readThreads(you, 'Watering');

  const [thread] = threads;

  invariant(thread, 'the accepted opening survived the kill');

  const messages = await waitFor(async () => {
    const history = await ctx.readHistory(you, thread.threadID);

    expect(history.map((entry) => entry.text)).toContain(answer);

    return history;
  });

  const listed = await you.act('conversation.list', {});

  invariant(listed.kind === 'done', JSON.stringify(listed));

  expect({
    threads: threads.map((entry) => entry.subject),
    messages: messages.map((entry) => [entry.text, entry.author.kind]),
    listed: listed.value.items.map((entry) => entry.threadID),
    programRuns: ctx.countProgramRuns(),
  }).toStrictEqual({
    threads: ['Watering'],
    messages: [
      [message, 'user'],
      [answer, 'agent'],
    ],
    listed: [thread.threadID],
    programRuns: 1,
  });
});

test('it keeps a schedule after an interrupted cancellation and cancels it once when you retry', async () => {
  const ctx = await setupTest();

  const faultPoint = 'before-commit:conversation.schedule-cancelled';

  await using first = await ctx.start(faultPoint);

  const token = await ctx.nixie.enrol(first);

  const beforeKill = ctx.nixie.connect(first, token);

  const scheduled = await beforeKill.act('conversation.schedule', {
    message: 'Check the gutters.',
    when: { at: Date.now() + 86_400_000 },
  });

  invariant(scheduled.kind === 'done', JSON.stringify(scheduled));

  const scheduleID = scheduled.value.scheduleID;
  const input = { scheduleID };
  const options = { clientActionID: 'cancel-gutters' };

  const cancelling = Promise.allSettled([
    beforeKill.act('conversation.cancel-schedule', input, options),
  ]);

  await waitForKill(first, faultPoint);
  await cancelling;

  await using second = await ctx.start(null);

  const you = ctx.nixie.connect(second, token);

  const before = await ctx.listSchedules(you);
  const cancelled = await you.act('conversation.cancel-schedule', input, options);
  const repeated = await you.act('conversation.cancel-schedule', input, options);
  const after = await ctx.listSchedules(you);

  expect({
    before: before.map((item) => [item.scheduleID, item.state]),
    after: after.map((item) => [item.scheduleID, item.state]),
    cancelled,
    repeated,
  }).toStrictEqual({
    before: [[scheduleID, 'scheduled']],
    after: [[scheduleID, 'cancelled']],
    cancelled: expect.objectContaining({ kind: 'done' }),
    repeated: cancelled,
  });
});

test.each([
  { faultPoint: 'before-commit:conversation.thread-opened' },
  { faultPoint: 'after-commit:conversation.thread-opened' },
])('it opens one scheduled thread and retains the next due time after $faultPoint', async (row) => {
  const ctx = await setupTest();

  const dayMs = 86_400_000;
  const message = 'Gutters\nCheck the gutters.';

  const opened = await startNixieHost(
    {
      dataPath: join(ctx.folder, 'nixie.db'),
      rootKeyPath: join(ctx.folder, 'root.key'),
      homeZone: 'UTC',
    },
    {
      clock: { ...systemClock, now: () => systemClock.now() - 2 * dayMs },
      ids: systemIDs,
      log: throwHookFailure,
    },
  );

  invariant(opened.kind === 'started', JSON.stringify(opened));
  registerTestCleanup(() => opened.nixie.stop({ graceMs: 0 }));

  const at = new Date(systemClock.now() - dayMs / 4).toISOString().slice(11, 16);

  const scheduled = await opened.nixie.you.act('conversation.schedule', {
    message,
    when: { schedule: { repeat: { frequency: 'daily', at: [at] }, zone: 'UTC', catchUp: 'once' } },
  });

  const paused = await opened.nixie.you.act('kernel.pause', {});

  await opened.nixie.stop({ graceMs: 0 });

  invariant(scheduled.kind === 'done', JSON.stringify(scheduled));
  invariant(paused.kind === 'done', JSON.stringify(paused));

  await using first = await ctx.start(row.faultPoint);

  const token = await ctx.nixie.enrol(first);

  const resuming = Promise.allSettled([ctx.nixie.connect(first, token).act('kernel.resume', {})]);

  await waitForKill(first, row.faultPoint);
  await resuming;

  await using second = await ctx.start(null);

  const you = ctx.nixie.connect(second, token);

  const thread = await waitFor(async () => {
    const threads = await ctx.readThreads(you, 'Gutters');

    expect(threads).toHaveLength(1);

    return threads[0];
  });

  invariant(thread);

  const messages = await waitFor(async () => {
    const history = await ctx.readHistory(you, thread.threadID);

    expect(history.map((entry) => entry.text)).toContain('The beds are watered.');

    return history;
  });

  const schedules = await ctx.listSchedules(you);

  const readAtMs = Date.now();

  expect({
    messages: messages.map((entry) => [entry.text, entry.scheduleID, entry.author.kind]),
    schedules: schedules.map((item) => [item.scheduleID, item.state, item.nextAtMs]),
  }).toStrictEqual({
    messages: [
      [message, scheduled.value.scheduleID, 'user'],
      ['The beds are watered.', null, 'agent'],
    ],
    schedules: [
      [scheduled.value.scheduleID, 'scheduled', expect.toBeWithin(readAtMs, readAtMs + dayMs)],
    ],
  });
});
