import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { ActionID } from '../../types.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: { log: { shortIDPrefix: 'shl' } },
    migrations: [],
  });

  const count = kit.operation({
    description: 'Counts the tools in the shed.',
    input: z.object({ shelf: z.string() }),
    output: z.object({ tools: z.string() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Count the tools.', fields: [] }),
    apply: (_tx, input) => Promise.resolve(done({ tools: `3 on ${input.shelf}` })),
  });

  const order = kit.operation({
    description: 'Orders a rake the shop refuses.',
    input: z.object({ refusal: z.string() }),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'service', id: 'test-shop' }],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Order a rake.', fields: [] }),
    apply: (tx, input) => tx.send({ refusal: input.refusal }),
    send: {
      intent: z.object({ refusal: z.string() }),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: (intent) => Promise.reject(new SendRefusedError(intent.refusal)),
      record: () => Promise.resolve(),
    },
  });

  const shed = kit.feature({
    operations: { 'shed.count': count, 'shed.order': order },
    projections: [
      kit.projection({
        name: 'logs',
        version: '1',
        kinds: ['shed.log-written'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const testHost = await startTestHost({
    features: [shed],
    resultsKeptMs: 31_536_000_000,
  });

  const owner = testHost.capability(['shed.count', 'shed.order', 'kernel.result', 'kernel.forget']);

  return {
    ...testHost,
    count: async (shelf: string) => {
      const counted = await owner.act('shed.count', { shelf });

      invariant(counted.kind === 'done', `the count ended ${counted.kind}`);

      return counted.actionID;
    },
    order: async (refusal: string) => {
      const ordered = await owner.act('shed.order', { refusal }, { waitForOutcomeMs: 5000 });

      invariant(ordered.kind === 'sent', `the order ended ${ordered.kind}`);

      return ordered.actionID;
    },

    // A shed log entry that repeats what an action returned.
    quote: (actionID: string) =>
      testHost.write(shed, (tx) =>
        tx.append({
          kind: 'shed.log-written',
          subject: tx.newSubject('shed.log'),
          references: [{ role: 'quotes', target: { type: 'kernel.action', id: actionID } }],
          payload: { text: 'the count said 3' },
        }),
      ),
    readResult: async (actionID: ActionID) => {
      const read = await owner.act('kernel.result', { actionID });

      invariant(read.kind === 'done', `the result read ended ${read.kind}`);

      return read.value.result;
    },
  };
}

test('it erases a result once it is a year old, and says it expired', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count('north');

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const result = await ctx.readResult(actionID);

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID,
    reason:
      'the result of this action expired: it is old enough that it was removed, which is no error',
  });
});

test('it erases a year-old result while nixie is paused', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count('north');

  await ctx.capability().act('kernel.pause', {});

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const result = await ctx.readResult(actionID);

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID,
    reason:
      'the result of this action expired: it is old enough that it was removed, which is no error',
  });
});

test('it keeps a result that is not yet a year old', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count('north');

  ctx.clock.advance(31_535_999_999);

  await ctx.runWorker('kernel.result-expiry');

  const result = await ctx.readResult(actionID);

  expect(result).toStrictEqual({
    kind: 'done',
    actionID,
    value: { tools: '3 on north' },
    sources: [],
  });
});

test('it erases what quotes an expired result', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count('north');

  await ctx.quote(actionID);

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const quotes = await ctx.readKindPayloads('shed.log-written');

  expect(quotes).toStrictEqual([{ kind: 'erased', erasedAtMs: expect.any(Number) }]);
});

test('it erases the outcome of a send once its result expires', async () => {
  const ctx = await setupTest();

  await ctx.order('the shop is out of rakes');

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const outcomes = await ctx.readKindPayloads('kernel.send-outcome');

  expect(outcomes).toStrictEqual([{ kind: 'erased', erasedAtMs: expect.any(Number) }]);
});

test('it still says a forgotten result was forgotten', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count('north');

  await ctx.capability().act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } });

  ctx.clock.advance(31_536_000_000);

  await ctx.runWorker('kernel.result-expiry');

  const result = await ctx.readResult(actionID);

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID,
    reason: 'the record of this action was forgotten',
  });
});
