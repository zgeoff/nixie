import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { SendRefusedError } from '../authoring/send-refused-error.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { OutboxReceipt } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed' } },
    migrations: [],
  });

  const plant = kit.operation({
    description: 'Plants seeds in a bed, once the owner agrees.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Plant a bed.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  });

  // The shop refuses for good, so the order settles late and its thread gets a notice.
  const order = kit.operation({
    description: 'Orders seeds from a shop that refuses.',
    input: z.object({}),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'service', id: 'test-shop' }],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Order seeds.', fields: [] }),
    apply: (tx) => {
      tx.send({});

      return Promise.resolve(done(null));
    },
    send: {
      intent: z.object({}),
      retry: { kind: 'with-key', windowMs: 60_000 },
      attempt: () => Promise.reject(new SendRefusedError('the shop is closed')),
      record: () => Promise.resolve(),
    },
  });

  const receipts: OutboxReceipt[] = [];

  const testHost = await startTestHost({
    features: [kit.feature({ operations: { 'garden.plant': plant, 'garden.order': order } })],
    workers: 'running',
    policy: (_wired, input) => {
      const reason = { text: 'the garden rules', credits: [] };

      if (input.operation === 'garden.plant' && input.check.kind === 'new') {
        return Promise.resolve({ kind: 'ask', reason, expiresAtMs: 5000 });
      }

      return Promise.resolve({ kind: 'allow', reason });
    },
    outbox: () => Promise.resolve(receipts.shift() ?? { kind: 'delivered' }),
  });

  await waitForQuiet();

  return {
    receipts,
    notices: testHost.notices,
    plant: () => testHost.capability().act('garden.plant', {}),
    order: async () => {
      await testHost.capability().act('garden.order', {});

      await waitForQuiet();
    },
    readQuestionStates: async () => {
      const listed = await testHost.capability().act('kernel.questions', {});

      return listed.kind === 'done' ? listed.value.map((question) => question.state.kind) : [];
    },
    advance: async (durationMs: number) => {
      await waitForQuiet();

      testHost.clock.advance(durationMs);

      await waitForQuiet();
    },
  };
}

test('#kernel.due expires a question at its expiry, and not before', async () => {
  const ctx = await setupTest();

  await ctx.plant();
  await ctx.advance(4999);

  const before = await ctx.readQuestionStates();

  await ctx.advance(1);

  const after = await ctx.readQuestionStates();

  expect({ before, after }).toStrictEqual({ before: ['open'], after: ['expired'] });
});

test('#kernel.due delivers a late notice once its commit queues it, with the clock still', async () => {
  const ctx = await setupTest();

  await ctx.order();

  expect(ctx.notices).toHaveLength(1);
});

test('#kernel.due tries a waiting notice again at its next try, and not before', async () => {
  const ctx = await setupTest();

  ctx.receipts.push({ kind: 'wait', reason: 'the thread is busy' });

  await ctx.order();
  await ctx.advance(29_999);

  const before = ctx.notices.length;

  await ctx.advance(1);

  expect({ before, after: ctx.notices.length }).toStrictEqual({ before: 1, after: 2 });
});
