import { expect, test } from 'bun:test';
import { ERASED_KIND, EVENTS_OWNER } from '@heynixie/events';
import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { pickErasedBy } from './pick-erased-by.ts';

async function setupTest() {
  const kit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

  const count = kit.operation({
    description: 'Counts the tools in the shed.',
    input: z.object({}),
    output: z.object({ tools: z.int() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Count the tools.', fields: [] }),
    apply: () => done({ tools: 3 }),
  });

  const shed = kit.feature({ operations: { 'shed.count': count } });

  const testHost = await startTestHost({ features: [shed], resultsKeptMs: 1000 });

  return {
    clock: testHost.clock,
    runExpiry: () => testHost.runWorker('kernel.result-expiry'),
    count: async () => {
      const counted = await testHost.capability().act('shed.count', {});

      invariant(counted.kind === 'done', `the count ended ${counted.kind}`);

      return counted.actionID;
    },
    forget: (actionID: string) =>
      testHost
        .capability()
        .act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } }),

    // The actor that the log's record of each erasure names.
    readEraserIDs: () =>
      testHost.store.withReadTransaction(async (tx) => {
        const rows = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('actor_id')
          .where('kind', '=', ERASED_KIND)
          .execute();

        return rows.map((row) => row.actor_id);
      }),
  };
}

test('it calls what the kernel erases as too old an expiry', async () => {
  const ctx = await setupTest();

  await ctx.count();

  ctx.clock.advance(1000);

  await ctx.runExpiry();

  const eraserIDs = await ctx.readEraserIDs();

  expect(eraserIDs.map((actorID) => pickErasedBy(actorID))).toStrictEqual(['expiry']);
});

test('it calls what the user forgets a forget', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count();

  await ctx.forget(actionID);

  const eraserIDs = await ctx.readEraserIDs();

  expect(eraserIDs.map((actorID) => pickErasedBy(actorID))).toStrictEqual(['forget']);
});

test.each([
  ['no erasure names the event', undefined],
  ['a restored store lacked its key', 'kernel'],
])('it does not say what erased an event when %s', (_case, actorID) => {
  expect(pickErasedBy(actorID)).toBeNull();
});
