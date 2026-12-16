import { expect, onTestFinished, test } from 'bun:test';
import { createWorkingCopy } from '@heynixie/handoff/takeover';
import { buildTestDestination, startTestSource } from '@heynixie/handoff/test-utils';
import invariant from 'tiny-invariant';
import { startHeadless } from './start-headless';

async function setupTest() {
  const source = await startTestSource();

  const receiver = buildTestDestination();

  const start = async (options: { dataDir?: string; keyFile?: string } = {}) => {
    const started = await startHeadless(
      {
        dataDir: options.dataDir ?? source.dataDir,
        keyFile: options.keyFile ?? source.keyFile,
        everyMs: 3_600_000,
      },
      { destination: receiver.destination, clock: source.clock, logger: () => {} },
    );

    onTestFinished(() => (started.kind === 'running' ? started.host.stop() : undefined));

    return started;
  };

  return {
    source,
    receiver,
    createWorkingCopy: async () =>
      createWorkingCopy({
        sourceDir: source.sourceDir,
        dataDir: source.dataDir,
        keyFile: source.keyFile,
        expectedSource: await source.readFingerprint(),
      }),
    startHeadless: start,
    startHost: async () => {
      const started = await start();

      invariant(
        started.kind === 'running',
        `the host refused to start: ${JSON.stringify(started)}`,
      );

      // the pass that the start runs at once ends before the test moves the clock
      await started.host.tick();

      return started.host;
    },
  };
}

test('it delivers the taken reminder once it is due, under v1 key', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  ctx.source.clock.advance(300_000);

  const result = await host
    .client({ id: 'operator-1', role: 'operator' })
    .call('reminders.deliver_due', {});

  expect(result).toStrictEqual({ kind: 'done', value: { sent: [pending.key] } });
});

test('it hands the destination the key, the note and the due time', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  ctx.source.clock.advance(300_000);

  await host.tick();

  expect(ctx.receiver.requests).toStrictEqual([
    { key: pending.key, note: 'Unload the kiln.', dueAt: '2027-03-09T00:05:00.000Z' },
  ]);
});

test('it holds a reminder back until it is due', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  ctx.source.clock.advance(60_000);

  await host.tick();

  const result = await host
    .client({ id: 'operator-1', role: 'operator' })
    .call('reminders.pending', {});

  expect(result).toStrictEqual({
    kind: 'done',
    value: [{ key: pending.key, dueAt: '2027-03-09T00:05:00.000Z' }],
  });
});

test('it sends the same key again after a failure between acceptance and its record', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  ctx.source.clock.advance(300_000);
  ctx.receiver.failAfterNextAccept();

  await host.tick().catch(() => {});

  const result = await host
    .client({ id: 'operator-1', role: 'operator' })
    .call('reminders.deliver_due', {});

  expect({
    result,
    requests: ctx.receiver.requests.map((delivery) => delivery.key),
    held: [...ctx.receiver.held],
  }).toStrictEqual({
    result: { kind: 'done', value: { sent: [pending.key] } },
    requests: [pending.key, pending.key],
    held: [pending.key],
  });
});

test('it answers a call whose delivery fails with the reason', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');
  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  ctx.source.clock.advance(300_000);
  ctx.receiver.failAfterNextAccept();

  const result = await host
    .client({ id: 'operator-1', role: 'operator' })
    .call('reminders.deliver_due', {});

  expect(result).toStrictEqual({
    kind: 'failed',
    reason: 'the destination failed after it kept the key',
  });
});

test('it sends nothing again after a restart once the destination answered', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');
  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const first = await ctx.startHost();

  ctx.source.clock.advance(300_000);

  await first.tick();
  await first.stop();

  const second = await ctx.startHost();

  await second.tick();

  expect(ctx.receiver.requests).toHaveLength(1);
});

test('it denies a write call from an actor the policy refuses, and runs nothing', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  ctx.source.clock.advance(300_000);

  const result = await host
    .client({ id: 'guest-1', role: 'guest' })
    .call('reminders.deliver_due', {});

  expect({
    result,
    requests: ctx.receiver.requests,
    pending: await host
      .client({ id: 'operator-1', role: 'operator' })
      .call('reminders.pending', {}),
  }).toStrictEqual({
    result: { kind: 'denied', reason: 'only the operator may call reminders.deliver_due' },
    requests: [],
    pending: { kind: 'done', value: [{ key: pending.key, dueAt: '2027-03-09T00:05:00.000Z' }] },
  });
});

test('it waits for an admitted call before it stops, and refuses calls after', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');
  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  const admitted = host
    .client({ id: 'operator-1', role: 'operator' })
    .call('reminders.pending', {});

  await host.stop();

  const results = [
    await admitted,
    await host.client({ id: 'operator-1', role: 'operator' }).call('reminders.pending', {}),
  ];

  expect(results.map((result) => result.kind)).toStrictEqual(['done', 'stopped']);
});

test('it refuses a folder that no takeover committed', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const started = await ctx.startHeadless({ dataDir: ctx.source.sourceDir });

  expect(started).toMatchObject({ kind: 'refused', code: 'not-handed-off' });
});

test('it refuses a second host on the same working copy', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();
  await ctx.createWorkingCopy();
  await ctx.startHost();

  const started = await ctx.startHeadless();

  expect(started).toMatchObject({ kind: 'refused', code: 'writer-held' });
});

test('it refuses a deployment key that does not open the working copy', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const started = await ctx.startHeadless({ keyFile: ctx.source.otherKeyFile });

  expect(started).toMatchObject({ kind: 'refused', code: 'key-mismatch' });
});
