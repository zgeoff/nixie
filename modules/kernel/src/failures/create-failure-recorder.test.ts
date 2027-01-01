import { expect, onTestFinished, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { testKernelContexts } from '../test-utils/test-kernel-contexts.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { ActionID, LogFields } from '../types.ts';
import { createFailureRecorder } from './create-failure-recorder.ts';

async function setupTest() {
  // The recorder waits on the host's clock. Stop it before the host disposes that clock.
  const cleanup = new AsyncDisposableStack();

  onTestFinished(cleanup.disposeAsync.bind(cleanup));

  const testHost = await startTestHost({ features: [] });

  const context = testKernelContexts.get(testHost);

  invariant(context !== undefined, 'the test host keeps its kernel context');

  // The words the host cuts, which it may learn after it starts.
  const secrets: string[] = [];
  const disk = { isFull: false };
  const lines: LogFields[] = [];

  const recorder = createFailureRecorder({
    clock: testHost.clock,
    scrubText: (text) => secrets.reduce((cut, secret) => cut.replaceAll(secret, '[cut]'), text),
    log: (event, fields) => {
      lines.push({ event, ...fields });
    },
  });

  cleanup.defer(recorder.stop);

  return {
    clock: testHost.clock,
    recorder,
    secrets,
    disk,
    lines,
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

    await ctx.recorder.recordFailure({
      worker: 'garden.weeder',
      reason: 'the hoe broke',
      error: { error: 'Error' },
    });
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

  await ctx.recorder.recordFailure({
    worker: 'garden.weeder',
    reason: 'the hoe broke',
    error: { error: 'Error' },
  });

  ctx.recorder.clearWorker('garden.weeder');

  await ctx.recorder.recordFailure({
    worker: 'garden.weeder',
    reason: 'the hoe broke',
    error: { error: 'Error' },
  });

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

  const failure = {
    worker: 'kernel.sends',
    reason: 'the rules table was busy',
    error: { error: 'Error' },
    send,
  };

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

  await ctx.recorder.recordFailure({
    worker: 'garden.weeder',
    reason: 'the hoe broke',
    error: { error: 'Error' },
  });

  await ctx.recorder.recordFailure({
    worker: 'garden.weeder',
    reason: 'the hoe broke',
    error: { error: 'Error' },
  });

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

test('it writes one line for a failure that repeats, one for a change of its class, and one as it recovers', async () => {
  const ctx = await setupTest();

  const broken = {
    worker: 'garden.weeder',
    reason: 'no hoe for turnip-7',
    error: { error: 'Error' },
  };

  const busy = { ...broken, error: { error: 'Error', code: 'SQLITE_BUSY' } };

  await ctx.recorder.recordFailure(broken);
  await ctx.recorder.recordFailure(broken);
  await ctx.recorder.recordFailure(busy);

  ctx.recorder.clearWorker('garden.weeder');
  ctx.recorder.clearWorker('garden.weeder');

  await ctx.recorder.recordFailure(broken);

  expect(ctx.lines).toStrictEqual([
    { event: 'kernel.worker_failed', worker: 'garden.weeder', error: 'Error' },
    { event: 'kernel.worker_failed', worker: 'garden.weeder', error: 'Error', code: 'SQLITE_BUSY' },
    { event: 'kernel.worker_recovered', worker: 'garden.weeder' },
    { event: 'kernel.worker_failed', worker: 'garden.weeder', error: 'Error' },
  ]);
});

test('it writes a line that names the action of a send that waits, and none of its reason', async () => {
  const ctx = await setupTest();

  const send = { actionID: toTagged<ActionID>('action-1'), operation: 'courier.mail' };

  await ctx.recorder.recordFailure({
    worker: 'kernel.sends',
    reason: 'no rule for turnip-7',
    error: { error: 'TypeError' },
    send,
  });

  ctx.recorder.clearSend(send.actionID);

  expect(ctx.lines).toStrictEqual([
    { event: 'kernel.worker_failed', worker: 'kernel.sends', ...send, error: 'TypeError' },
    { event: 'kernel.send_wait_ended', worker: 'kernel.sends', ...send },
  ]);
});

test('it writes a line for an index that stopped, and none of its reason', async () => {
  const ctx = await setupTest();

  ctx.recorder.recordStopped({ name: 'garden-beds', reason: 'no room for turnip-7' });

  expect(ctx.lines).toStrictEqual([{ event: 'kernel.index_stopped', index: 'garden-beds' }]);
});

test('it lists a projection that needs a rebuild, and writes a line with none of its reason', async () => {
  const ctx = await setupTest();

  ctx.recorder.recordMarked({ name: 'garden-beds', reason: 'no room for turnip-7' });

  const listed = ctx.recorder.list();

  expect({ listed, lines: ctx.lines }).toStrictEqual({
    listed: [
      {
        worker: 'garden-beds',
        times: 1,
        sinceMs: expect.any(Number),
        reason: 'no room for turnip-7',
        needsRebuild: true,
      },
    ],
    lines: [{ event: 'kernel.projection_marked', projection: 'garden-beds' }],
  });
});
