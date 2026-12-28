import { expect, test } from 'bun:test';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { createTimerParts } from '../create-timer-parts.ts';
import { buildGardenFeature, recordDelivery } from '../test-utils/build-garden-feature.ts';
import { buildTimerReferences } from '../timers/build-timer-references.ts';

async function setupTest() {
  const bed = { type: 'garden.delivery', id: 'bed-1' } as const;
  const shed = { type: 'garden.delivery', id: 'shed-1' } as const;
  const dueAtMs = 10_000;
  const garden = buildGardenFeature();

  const scheduled = createTimerParts({
    handlers: { garden: garden.handler(recordDelivery) },
  });

  const host = await startTestHost({
    features: [scheduled.feature, garden.feature],
    workers: 'running',
  });

  await waitForQuiet();

  const act = async (operation: string, input: object) => {
    const result = await host.capability().actByName(operation, input);

    invariant(result.kind === 'done', `${operation} came back as ${result.kind}`);

    await waitForQuiet();
  };

  // The kernel holds or lets through only a subject that the log knows.
  await host.write(garden.feature, async (tx) => {
    for (const subject of [bed, shed]) {
      await tx.append({
        kind: 'garden.delivered',
        subject,
        references: buildTimerReferences([]),
        payload: { key: subject.id, attempt: 0, dueAtMs: 0, payload: {} },
      });
    }
  });

  // One time that serves the bed, one that serves the bed and the shed, and one that serves nothing.
  await host.write(scheduled.feature, async (tx) => {
    const timer = { topic: 'garden', dueAtMs, payload: {} };

    await scheduled.timers.at(tx.wired, { ...timer, key: 'garden/bed', subjects: [bed] });
    await scheduled.timers.at(tx.wired, { ...timer, key: 'garden/both', subjects: [shed, bed] });
    await scheduled.timers.at(tx.wired, { ...timer, key: 'garden/path' });
  });

  return {
    bed,
    shed,
    act,
    comeDue: async () => {
      host.clock.advance(dueAtMs);

      await waitForQuiet();
    },
    runWork: () => host.runWorker('timers.due-timers'),
    readDelivered: async () => {
      const rows = await host.read(garden.feature, (tx) => garden.readDeliveries(tx));

      return rows.map((row) => row.key).filter((key) => key.startsWith('garden/'));
    },
  };
}

test('it brings nothing in a pause of all of nixie, and keeps no worker busy', async () => {
  const ctx = await setupTest();

  await ctx.act('kernel.pause', {});
  await ctx.comeDue();

  expect({ delivered: await ctx.readDelivered(), nextAtMs: await ctx.runWork() }).toStrictEqual({
    delivered: [],
    nextAtMs: null,
  });
});

test('it brings a time in a pause once a subject that the time serves was let through', async () => {
  const ctx = await setupTest();

  await ctx.act('kernel.pause', {});
  await ctx.comeDue();
  await ctx.act('kernel.resume', { only: ctx.bed });

  const delivered = await ctx.readDelivered();

  expect(delivered).toStrictEqual(['garden/bed', 'garden/both']);
});

test('it brings the times that waited at once when the user resumes nixie', async () => {
  const ctx = await setupTest();

  await ctx.act('kernel.pause', {});
  await ctx.comeDue();
  await ctx.act('kernel.resume', {});

  const delivered = await ctx.readDelivered();

  expect(delivered).toStrictEqual(['garden/bed', 'garden/both', 'garden/path']);
});

test('it brings a time whose subject alone is held, for its feature to weigh', async () => {
  const ctx = await setupTest();

  await ctx.act('kernel.pause', { only: ctx.bed });
  await ctx.comeDue();

  const delivered = await ctx.readDelivered();

  expect(delivered).toStrictEqual(['garden/bed', 'garden/both', 'garden/path']);
});

test('it keeps a time whose subject is held by itself and by a pause of all of nixie', async () => {
  const ctx = await setupTest();

  await ctx.act('kernel.pause', { only: ctx.bed });
  await ctx.act('kernel.pause', {});
  await ctx.comeDue();

  const delivered = await ctx.readDelivered();

  expect(delivered).toStrictEqual([]);
});

test('it brings a time in a pause for the subject let through, though another it serves is held', async () => {
  const ctx = await setupTest();

  await ctx.act('kernel.pause', { only: ctx.shed });
  await ctx.act('kernel.pause', {});
  await ctx.act('kernel.resume', { only: ctx.bed });
  await ctx.comeDue();

  const delivered = await ctx.readDelivered();

  expect(delivered).toStrictEqual(['garden/bed', 'garden/both']);
});
