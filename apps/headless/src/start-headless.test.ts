import { expect, onTestFinished, test } from 'bun:test';
import type { Destination } from '@heynixie/handoff/runtime';
import { createWorkingCopy } from '@heynixie/handoff/takeover';
import { buildTestDestination, startTestSource } from '@heynixie/handoff/test-utils';
import { makeErasureRunner } from '@heynixie/log/erasure';
import { decisionContexts, writeRecords } from '@heynixie/log/records';
import {
  buildTestErasable,
  buildTestErasureEffects,
  readTestRecordRows,
} from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { startHeadless } from './start-headless';

async function setupTest() {
  const source = await startTestSource();

  const receiver = buildTestDestination();

  // holds each accept until release, once isHeld is set
  const gate = {
    accepting: Promise.withResolvers<void>(),
    release: Promise.withResolvers<void>(),
    isHeld: false,
  };

  const destination: Destination = {
    accept: async (delivery, signal) => {
      gate.accepting.resolve();

      if (gate.isHeld) {
        await gate.release.promise;
      }

      return receiver.destination.accept(delivery, signal);
    },
  };

  const start = async (options: { dataDir?: string; keyFile?: string } = {}) => {
    const started = await startHeadless(
      {
        dataDir: options.dataDir ?? source.dataDir,
        keyFile: options.keyFile ?? source.keyFile,
        everyMs: 3_600_000,
      },
      { destination, clock: source.clock, logger: () => {} },
    );

    onTestFinished(() => (started.kind === 'running' ? started.host.stop() : undefined));

    return started;
  };

  return {
    source,
    receiver,
    gate,

    // forgets one record in the source through v1's own erasure runner
    forget: async (sequence: number) => {
      const rows = await readTestRecordRows(source.writer);

      const keyID = rows.find((row) => row.sequence === sequence)?.key_id;

      invariant(typeof keyID === 'string', `the record ${String(sequence)} has no key`);

      const runner = makeErasureRunner({
        log: source.log,
        definitions: () => ({ snapshotHash: 'sha256:test' }),
        effects: buildTestErasureEffects().effects,
      });

      const handle = runner.register(
        buildTestErasable({
          kind: 'record',
          childKind: 'image',
          events: [],
          targets: [{ id: String(sequence), keyIDs: [keyID], childIDs: [] }],
        }),
      );

      await handle.begin({ id: String(sequence) }, { by: 'user' });
      await handle.finish(String(sequence));
    },
    createWorkingCopy: async () =>
      createWorkingCopy({
        sourceDir: source.sourceDir,
        dataDir: source.dataDir,
        keyFile: source.keyFile,
        expectedSource: await source.readFingerprint(),
        holdSources: [],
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
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.pending', 'reminders.deliver_due'])
    .call('reminders.deliver_due', {});

  expect(result).toStrictEqual({ kind: 'done', value: { sent: [pending.key], failed: [] } });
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
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.pending', 'reminders.deliver_due'])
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

  await host.tick();

  const result = await host
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.pending', 'reminders.deliver_due'])
    .call('reminders.deliver_due', {});

  expect({
    result,
    requests: ctx.receiver.requests.map((delivery) => delivery.key),
    held: [...ctx.receiver.held],
  }).toStrictEqual({
    result: { kind: 'done', value: { sent: [pending.key], failed: [] } },
    requests: [pending.key, pending.key],
    held: [pending.key],
  });
});

test('it answers a call whose delivery fails with the key it could not send', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  ctx.source.clock.advance(300_000);
  ctx.receiver.failAfterNextAccept();

  const result = await host
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.deliver_due'])
    .call('reminders.deliver_due', {});

  expect(result).toStrictEqual({ kind: 'done', value: { sent: [], failed: [pending.key] } });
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
    .client({ id: 'guest-1', role: 'guest' }, ['reminders.deliver_due'])
    .call('reminders.deliver_due', {});

  expect({
    result,
    requests: ctx.receiver.requests,
    pending: await host
      .client({ id: 'operator-1', role: 'operator' }, [
        'reminders.pending',
        'reminders.deliver_due',
      ])
      .call('reminders.pending', {}),
  }).toStrictEqual({
    result: { kind: 'denied', reason: 'only the operator may call reminders.deliver_due' },
    requests: [],
    pending: { kind: 'done', value: [{ key: pending.key, dueAt: '2027-03-09T00:05:00.000Z' }] },
  });
});

test('it answers stopped to a delivery whose policy had not answered when stop began', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');
  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  ctx.source.clock.advance(300_000);

  const call = host
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.deliver_due'])
    .call('reminders.deliver_due', {});

  await host.stop();

  expect({ result: await call, requests: ctx.receiver.requests }).toStrictEqual({
    result: { kind: 'stopped' },
    requests: [],
  });
});

test('it finishes a delivery that was sending when stop began, and returns what it sent', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');

  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  ctx.source.clock.advance(300_000);

  ctx.gate.isHeld = true;

  const call = host
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.deliver_due'])
    .call('reminders.deliver_due', {});

  await ctx.gate.accepting.promise;

  const stopping = host.stop();

  ctx.gate.release.resolve();

  await stopping;

  expect({ result: await call, held: [...ctx.receiver.held] }).toStrictEqual({
    result: { kind: 'done', value: { sent: [pending.key], failed: [] } },
    held: [pending.key],
  });
});

test('it answers stopped to a call made after stop', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  await host.stop();

  const result = await host
    .client({ id: 'operator-1', role: 'operator' }, ['reminders.pending'])
    .call('reminders.pending', {});

  expect(result).toStrictEqual({ kind: 'stopped' });
});

test('it reads v1 history for the operator, a forgotten message as forgotten and no text', async () => {
  const ctx = await setupTest();
  const kept = await ctx.source.writeSealedMessage('Pack the tent.');
  const lost = await ctx.source.writeSealedMessage('Mend the sail.');

  await ctx.forget(lost);
  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  const result = await host
    .client({ id: 'operator-1', role: 'operator' }, ['history.read'])
    .call('history.read', { afterSequence: kept - 1, limit: 2 });

  expect(result).toStrictEqual({
    kind: 'done',
    value: {
      records: [
        { sequence: kept, kind: 'owner_message', content: 'readable' },
        { sequence: lost, kind: 'owner_message', content: 'forgotten' },
      ],
    },
  });
});

test('it reads history whose decision names a feature this host never loaded', async () => {
  const ctx = await setupTest();

  onTestFinished(() => {
    decisionContexts.set([]);
  });

  decisionContexts.set(['orchard']);

  const [record] = await writeRecords(ctx.source.log, [
    {
      kind: 'tool_called',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      contentSource: 'owner',
      decision: {
        outcome: 'allow',
        stage: 2,
        rule: null,
        inputs: {
          toolList: ['garden.water'],
          context: 'orchard',
          definitionID: null,
          sources: ['owner'],
          turnMessageSequence: null,
        },
      },
      erasable: { text: 'Water the pear trees.' },
    },
  ]);

  invariant(record !== undefined);

  await ctx.source.stop();

  decisionContexts.set([]);

  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  const result = await host
    .client({ id: 'operator-1', role: 'operator' }, ['history.read'])
    .call('history.read', { afterSequence: record.sequence - 1, limit: 1 });

  expect(result).toStrictEqual({
    kind: 'done',
    value: { records: [{ sequence: record.sequence, kind: 'tool_called', content: 'readable' }] },
  });
});

test('it denies history to an actor who is not the operator', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const host = await ctx.startHost();

  const result = await host
    .client({ id: 'guest-1', role: 'guest' }, ['history.read'])
    .call('history.read', { afterSequence: 0, limit: 10 });

  expect(result).toStrictEqual({
    kind: 'denied',
    reason: 'only the operator may call history.read',
  });
});

test('it refuses a folder that no takeover committed', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const started = await ctx.startHeadless({ dataDir: ctx.source.sourceDir });

  expect(started).toStrictEqual({
    kind: 'refused',
    code: 'not-handed-off',
    reason: expect.any(String),
  });
});

test('it refuses a second host on the same working copy', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();
  await ctx.createWorkingCopy();
  await ctx.startHost();

  const started = await ctx.startHeadless();

  expect(started).toStrictEqual({
    kind: 'refused',
    code: 'writer-held',
    reason: expect.any(String),
  });
});

test('it refuses a deployment key that does not open the working copy', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();
  await ctx.createWorkingCopy();

  const started = await ctx.startHeadless({ keyFile: ctx.source.otherKeyFile });

  expect(started).toStrictEqual({
    kind: 'refused',
    code: 'key-mismatch',
    reason: expect.any(String),
  });
});
