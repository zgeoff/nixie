import { expect, onTestFinished, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { testKernelContexts } from '../test-utils/test-kernel-contexts.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { ActionID } from '../types.ts';
import { createFailureRecorder } from './create-failure-recorder.ts';
import type { WorkFailure } from './types.ts';

async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const context = testKernelContexts.get(testHost);

  invariant(context !== undefined, 'the test host keeps its kernel context');

  // The words the host cuts, which it may learn after it starts.
  const secrets: string[] = [];
  const disk = { isFull: false };

  // What the host's own output shows.
  const warnings: WorkFailure[] = [];

  const recorder = createFailureRecorder({
    clock: testHost.clock,
    scrubText: (text) => secrets.reduce((cut, secret) => cut.replaceAll(secret, '[cut]'), text),
    onFailure: (failure) => {
      warnings.push(failure);
    },
  });

  onTestFinished(() => recorder.stop());

  return {
    clock: testHost.clock,
    recorder,
    secrets,
    disk,
    warnings,
    start: () => {
      recorder.start((work) =>
        disk.isFull ? Promise.reject(new Error('the disk is full')) : context.write(work),
      );
    },
    readEvents: () =>
      context.read(async (ktx) => {
        const envelopes = await context.log.read(ktx.tx, { limit: 1000 });

        return Promise.all(
          envelopes
            .filter((envelope) => envelope.subject.type === 'kernel.worker')
            .map(async (envelope) => ({
              kind: envelope.kind,
              clear: envelope.clear,
              payload: await context.log.readPayload(ktx.tx, envelope.eventID),
            })),
        );
      }),
  };
}

test('it logs a failure that repeats for a day once as it shows and once as it clears, after the first', async () => {
  const ctx = await setupTest();

  ctx.start();

  for (let minute = 0; minute < 1440; minute += 1) {
    ctx.clock.advance(60_000);

    await ctx.recorder.recordFailure({ worker: 'garden.weeder', reason: 'the hoe broke' });
  }

  await waitForQuiet();

  ctx.recorder.clearWorker('garden.weeder');

  await waitForQuiet();

  const events = await ctx.readEvents();

  expect(events).toStrictEqual([
    {
      kind: 'kernel.worker-failed',
      clear: { worker: 'garden.weeder' },
      payload: { kind: 'present', payload: { reason: 'the hoe broke' } },
    },
    {
      kind: 'kernel.worker-failing',
      clear: { worker: 'garden.weeder', sinceMs: 60_000 },
      payload: { kind: 'present', payload: { reason: 'the hoe broke' } },
    },
    {
      kind: 'kernel.worker-recovered',
      clear: { worker: 'garden.weeder', sinceMs: 60_000 },
      payload: { kind: 'present', payload: {} },
    },
  ]);
});

test('it neither lists nor logs as failing a worker that failed once between successes', async () => {
  const ctx = await setupTest();

  ctx.start();

  await ctx.recorder.recordFailure({ worker: 'garden.weeder', reason: 'the hoe broke' });

  ctx.recorder.clearWorker('garden.weeder');

  await ctx.recorder.recordFailure({ worker: 'garden.weeder', reason: 'the hoe broke' });

  await waitForQuiet();

  const events = await ctx.readEvents();

  expect({ listed: ctx.recorder.list(), kinds: events.map((event) => event.kind) }).toStrictEqual({
    listed: [],
    kinds: ['kernel.worker-failed'],
  });
});

test('it cuts a secret that nixie loads only after an index stopped, from the list and the log', async () => {
  const ctx = await setupTest();

  ctx.recorder.recordStopped({ name: 'garden-beds', reason: 'no room for turnip-7' });
  ctx.secrets.push('turnip-7');
  ctx.start();

  await waitForQuiet();

  const events = await ctx.readEvents();

  expect({ listed: ctx.recorder.list(), events }).toStrictEqual({
    listed: [
      {
        worker: 'garden-beds',
        times: 1,
        sinceMs: 0,
        reason: 'no room for [cut]',
        untilRestart: true,
      },
    ],
    events: [
      {
        kind: 'kernel.worker-failing',
        clear: { worker: 'garden-beds', sinceMs: 0, untilRestart: true },
        payload: { kind: 'present', payload: { reason: 'no room for [cut]' } },
      },
    ],
  });
});

test('it logs a change 30 seconds after the store refused it', async () => {
  const ctx = await setupTest();

  ctx.disk.isFull = true;

  ctx.start();
  ctx.recorder.recordStopped({ name: 'garden-beds', reason: 'no room' });

  await waitForQuiet();

  ctx.disk.isFull = false;

  ctx.clock.advance(30_000);

  await waitForQuiet();

  const events = await ctx.readEvents();

  expect(events.map((event) => event.kind)).toStrictEqual(['kernel.worker-failing']);
});

test('it never logs the reason of a send that stopped waiting before the reason was written', async () => {
  const ctx = await setupTest();

  const send = { actionID: toTagged<ActionID>('action-1'), operation: 'courier.mail' };
  const failure = { worker: 'kernel.sends', reason: 'the rules table was busy', send };

  await ctx.recorder.recordFailure(failure);
  await ctx.recorder.recordFailure(failure);

  ctx.recorder.clearSend(send.actionID);
  ctx.start();

  await waitForQuiet();

  const events = await ctx.readEvents();

  expect(events).toStrictEqual([
    {
      kind: 'kernel.worker-failing',
      clear: {
        worker: 'kernel.sends',
        sinceMs: 0,
        actionID: 'action-1',
        operation: 'courier.mail',
      },
      payload: { kind: 'present', payload: {} },
    },
    {
      kind: 'kernel.worker-recovered',
      clear: {
        worker: 'kernel.sends',
        sinceMs: 0,
        actionID: 'action-1',
        operation: 'courier.mail',
      },
      payload: { kind: 'present', payload: {} },
    },
  ]);
});

test('it logs that a worker showed, and why, when it recovered before the log could hold it', async () => {
  const ctx = await setupTest();

  await ctx.recorder.recordFailure({ worker: 'garden.weeder', reason: 'the hoe broke' });
  await ctx.recorder.recordFailure({ worker: 'garden.weeder', reason: 'the hoe broke' });

  ctx.recorder.clearWorker('garden.weeder');
  ctx.start();

  await waitForQuiet();

  const events = await ctx.readEvents();

  expect(events).toStrictEqual([
    {
      kind: 'kernel.worker-failing',
      clear: { worker: 'garden.weeder', sinceMs: 0 },
      payload: { kind: 'present', payload: { reason: 'the hoe broke' } },
    },
    {
      kind: 'kernel.worker-recovered',
      clear: { worker: 'garden.weeder', sinceMs: 0 },
      payload: { kind: 'present', payload: {} },
    },
  ]);
});

test("it cuts a known secret from the warning in the host's own output", async () => {
  const ctx = await setupTest();

  ctx.secrets.push('turnip-7');

  await ctx.recorder.recordFailure({ worker: 'garden.weeder', reason: 'no hoe for turnip-7' });

  expect(ctx.warnings).toStrictEqual([{ worker: 'garden.weeder', reason: 'no hoe for [cut]' }]);
});
