import { expect, mock, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { ignoreRejection } from '@zgeoff/std';
import { z } from 'zod';
import { buildStubHarnessChannel } from '../test-utils/build-stub-harness-channel';
import { waitForCondition } from '../wait/wait-for-condition';
import { startHarnessLink } from './start-harness-link';

test('it starts the clock at the time the harness passed', () => {
  const stub = buildStubHarnessChannel();
  const link = startHarnessLink({ NIXIE_TEST_CLOCK_MS: '1000000' }, stub.channel);

  expect(link.clock.now()).toBe(1_000_000);
});

test('it passes a fault point that no arm names at once, and sends nothing', async () => {
  const stub = buildStubHarnessChannel();

  const link = startHarnessLink(
    { NIXIE_TEST_FAULT_POINTS: '[{"point":"claim.after"}]' },
    stub.channel,
  );

  await link.waitAtFaultPoint('step.commit.before', { kind: 'task', id: 'task-1' });

  expect(stub.sent).toStrictEqual([]);
});

test('it holds an armed fault point until the harness releases the arrival', async () => {
  const stub = buildStubHarnessChannel();

  const link = startHarnessLink(
    { NIXIE_TEST_FAULT_POINTS: '[{"point":"claim.after"}]' },
    stub.channel,
  );

  const held = link.waitAtFaultPoint('claim.after', { kind: 'task', id: 'task-1' });

  await waitForCondition(() => stub.sent.length === 1);

  const statusBeforeRelease = Bun.peek.status(held);

  stub.sendToLink({ type: 'release', arrivalID: 1 });

  await expect(held).toResolve();

  expect(statusBeforeRelease).toBe('pending');

  expect(stub.sent).toStrictEqual([
    { type: 'arrived', arrivalID: 1, point: 'claim.after', work: { kind: 'task', id: 'task-1' } },
  ]);
});

test('it holds an arm only as many times as it names', async () => {
  const stub = buildStubHarnessChannel();

  const link = startHarnessLink(
    { NIXIE_TEST_FAULT_POINTS: '[{"point":"claim.after","times":1}]' },
    stub.channel,
  );

  ignoreRejection(
    link.waitAtFaultPoint('claim.after', { kind: 'task', id: 'task-1' }),
    'the held point stays closed for the whole test',
  );

  await link.waitAtFaultPoint('claim.after', { kind: 'task', id: 'task-2' });

  expect(stub.sent).toHaveLength(1);
});

test('it holds only the work of the kind and the ID an arm names', async () => {
  const stub = buildStubHarnessChannel();

  const link = startHarnessLink(
    { NIXIE_TEST_FAULT_POINTS: '[{"point":"claim.after","kind":"action","workID":"action-1"}]' },
    stub.channel,
  );

  await link.waitAtFaultPoint('claim.after', { kind: 'task', id: 'action-1' });
  await link.waitAtFaultPoint('claim.after', { kind: 'action', id: 'action-2' });

  ignoreRejection(
    link.waitAtFaultPoint('claim.after', { kind: 'action', id: 'action-1' }),
    'the held point stays closed for the whole test',
  );

  expect(stub.sent).toStrictEqual([
    {
      type: 'arrived',
      arrivalID: 1,
      point: 'claim.after',
      work: { kind: 'action', id: 'action-1' },
    },
  ]);
});

test('it holds a fault point the harness arms after start', async () => {
  const stub = buildStubHarnessChannel();
  const link = startHarnessLink({}, stub.channel);

  stub.sendToLink({
    type: 'request',
    requestID: 1,
    operation: 'arm',
    args: { point: 'renew.after' },
  });

  await waitForCondition(() => stub.sent.length === 1);

  ignoreRejection(
    link.waitAtFaultPoint('renew.after', { kind: 'task', id: 'task-1' }),
    'the held point stays closed for the whole test',
  );

  expect(stub.sent).toStrictEqual([
    { type: 'reply', requestID: 1, result: null },
    { type: 'arrived', arrivalID: 1, point: 'renew.after', work: { kind: 'task', id: 'task-1' } },
  ]);
});

test('it advances the clock and wakes its sleepers for an advance', async () => {
  const stub = buildStubHarnessChannel();
  const link = startHarnessLink({ NIXIE_TEST_CLOCK_MS: '0' }, stub.channel);
  const sleep = link.clock.sleep(5000);

  stub.sendToLink({
    type: 'request',
    requestID: 1,
    operation: 'advance',
    args: { durationMs: 5000 },
  });

  await expect(sleep).toResolve();

  expect(link.clock.now()).toBe(5000);
});

test('it reports an advance settled only once the work of the runner it woke ends', async () => {
  const stub = buildStubHarnessChannel();
  const link = startHarnessLink({ NIXIE_TEST_CLOCK_MS: '0' }, stub.channel);
  const claim = Promise.withResolvers<void>();
  const progress = { started: false, sentBeforeEnd: -1 };

  ignoreRejection(
    (async () => {
      await link.clock.sleep(1000);

      await link.workTracker.runWork(async () => {
        progress.started = true;

        await claim.promise;

        progress.sentBeforeEnd = stub.sent.length;
      });
    })(),
    'work that fails leaves its mark out of what the test reads',
  );

  stub.sendToLink({
    type: 'request',
    requestID: 1,
    operation: 'advance',
    args: { durationMs: 1000, settle: true },
  });

  await waitForCondition(() => progress.started);

  claim.resolve();

  await waitForCondition(() => stub.sent.length === 1);

  expect({ sentBeforeEnd: progress.sentBeforeEnd, sent: stub.sent }).toStrictEqual({
    sentBeforeEnd: 0,
    sent: [{ type: 'reply', requestID: 1, result: { settled: true } }],
  });
});

test('it reports an advance settled only once a runner that another woke before the reply ends its work', async () => {
  const stub = buildStubHarnessChannel();
  const link = startHarnessLink({ NIXIE_TEST_CLOCK_MS: '0' }, stub.channel);
  const read = Promise.withResolvers<void>();
  const secondClaim = Promise.withResolvers<void>();

  const wake = new AbortController();

  const progress = { firstEnded: false, secondStarted: false, sentBeforeSecondEnd: -1 };

  ignoreRejection(
    (async () => {
      await link.clock.sleep(1000);

      await link.workTracker.runWork(() => {
        ignoreRejection(
          link.workTracker.runWork(async () => {
            await read.promise;

            wake.abort();
          }),
          'work that fails leaves its mark out of what the test reads',
        );

        return Promise.resolve();
      });

      progress.firstEnded = true;
    })(),
    'work that fails leaves its mark out of what the test reads',
  );

  ignoreRejection(
    (async () => {
      await link.clock.sleep(60_000, wake.signal);

      await link.workTracker.runWork(async () => {
        progress.secondStarted = true;

        await secondClaim.promise;

        progress.sentBeforeSecondEnd = stub.sent.length;
      });
    })(),
    'work that fails leaves its mark out of what the test reads',
  );

  stub.sendToLink({
    type: 'request',
    requestID: 1,
    operation: 'advance',
    args: { durationMs: 1000, settle: true },
  });

  await waitForCondition(() => progress.firstEnded);

  read.resolve();

  await waitForCondition(() => progress.secondStarted);

  secondClaim.resolve();

  await waitForCondition(() => stub.sent.length === 1);

  expect({ sentBeforeSecondEnd: progress.sentBeforeSecondEnd, sent: stub.sent }).toStrictEqual({
    sentBeforeSecondEnd: 0,
    sent: [{ type: 'reply', requestID: 1, result: { settled: true } }],
  });
});

test('it reports an advance settled while the runner it woke waits at an armed fault point', async () => {
  const stub = buildStubHarnessChannel();

  const link = startHarnessLink(
    { NIXIE_TEST_CLOCK_MS: '0', NIXIE_TEST_FAULT_POINTS: '[{"point":"claim.after"}]' },
    stub.channel,
  );

  ignoreRejection(
    (async () => {
      await link.clock.sleep(1000);

      await link.workTracker.runWork(() =>
        link.waitAtFaultPoint('claim.after', { kind: 'task', id: 'task-1' }),
      );
    })(),
    'work that fails leaves its mark out of what the test reads',
  );

  stub.sendToLink({
    type: 'request',
    requestID: 1,
    operation: 'advance',
    args: { durationMs: 1000, settle: true, settleTimeoutMs: 1000 },
  });

  await waitForCondition(() => stub.sent.length === 2);

  expect(stub.sent).toStrictEqual([
    { type: 'arrived', arrivalID: 1, point: 'claim.after', work: { kind: 'task', id: 'task-1' } },
    { type: 'reply', requestID: 1, result: { settled: true } },
  ]);
});

test('it reports an advance unsettled when the work of a runner it woke outlasts the timeout', async () => {
  const stub = buildStubHarnessChannel();
  const link = startHarnessLink({ NIXIE_TEST_CLOCK_MS: '0' }, stub.channel);
  const claim = Promise.withResolvers<void>();

  onTestFinished(() => {
    claim.resolve();
  });

  ignoreRejection(
    (async () => {
      await link.clock.sleep(1000);
      await link.workTracker.runWork(() => claim.promise);
    })(),
    'work that fails leaves its mark out of what the test reads',
  );

  stub.sendToLink({
    type: 'request',
    requestID: 1,
    operation: 'advance',
    args: { durationMs: 1000, settle: true, settleTimeoutMs: 50 },
  });

  await waitForCondition(() => stub.sent.length === 1);

  expect(stub.sent).toStrictEqual([{ type: 'reply', requestID: 1, result: { settled: false } }]);
});

test('it runs a registered operation and replies with its result', async () => {
  const stub = buildStubHarnessChannel();
  const link = startHarnessLink({}, stub.channel);

  link.registerOperation('double', z.number(), (args) => args * 2);
  stub.sendToLink({ type: 'request', requestID: 7, operation: 'double', args: 21 });

  await waitForCondition(() => stub.sent.length === 1);

  expect(stub.sent).toStrictEqual([{ type: 'reply', requestID: 7, result: 42 }]);
});

test('it replies with the error of an operation that throws', async () => {
  const stub = buildStubHarnessChannel();
  const link = startHarnessLink({}, stub.channel);

  link.registerOperation('fail', z.null(), () => {
    throw new Error('the operation failed');
  });

  stub.sendToLink({ type: 'request', requestID: 2, operation: 'fail', args: null });

  await waitForCondition(() => stub.sent.length === 1);

  expect(stub.sent).toStrictEqual([{ type: 'reply', requestID: 2, error: 'the operation failed' }]);
});

test('it replies with an error to arguments the operation schema refuses', async () => {
  const stub = buildStubHarnessChannel();
  const link = startHarnessLink({}, stub.channel);
  const operation = mock((args: number) => args);

  link.registerOperation('double', z.number(), operation);
  stub.sendToLink({ type: 'request', requestID: 4, operation: 'double', args: 'twenty' });

  await waitForCondition(() => stub.sent.length === 1);

  expect(stub.sent).toStrictEqual([
    {
      type: 'reply',
      requestID: 4,
      error: expect.toInclude('Invalid input: expected number, received string'),
    },
  ]);

  expect(operation).not.toHaveBeenCalled();
});

test('it replies with an error to an operation it does not have', async () => {
  const stub = buildStubHarnessChannel();

  startHarnessLink({}, stub.channel);

  stub.sendToLink({ type: 'request', requestID: 3, operation: 'nope', args: null });

  await waitForCondition(() => stub.sent.length === 1);

  expect(stub.sent).toStrictEqual([
    { type: 'reply', requestID: 3, error: 'nixie has no harness operation nope' },
  ]);
});

test('it tells the harness when nixie is ready', () => {
  const stub = buildStubHarnessChannel();
  const link = startHarnessLink({}, stub.channel);

  link.sendReady();

  expect(stub.sent).toStrictEqual([{ type: 'ready' }]);
});

test('it refuses to send when nixie runs without the crash harness IPC channel', async () => {
  const nixie = Bun.spawn(
    [process.execPath, join(import.meta.dir, '../test-utils/run-stub-nixie.ts')],
    { stdin: 'ignore', stdout: 'ignore', stderr: 'pipe' },
  );

  onTestFinished(() => {
    nixie.kill('SIGKILL');
  });

  const stderr = await new Response(nixie.stderr).text();

  const code = await nixie.exited;

  expect(code).toBe(1);
  expect(stderr).toInclude('nixie runs without the crash harness IPC channel');
});
