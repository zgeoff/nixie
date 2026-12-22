import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';

async function setupTest() {
  const kit = defineFeature<object>()({ name: 'kite', subjects: {}, migrations: [] });

  // An attempt that finds a second place, as a redirect leads to one, and goes there on an allow.
  const fly = kit.operation({
    description: 'Flies a kite to a field.',
    input: z.object({ field: z.string() }),
    output: z.null(),
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [{ kind: 'host', id: 'field.test' }],
      widensAccess: false,
    }),
    describe: (input) => ({ sentence: `Fly to ${input.field}.`, fields: [] }),
    apply: (tx, input) => tx.send({ field: input.field }),
    send: {
      intent: z.object({ field: z.string() }),
      retry: { kind: 'never' },
      attempt: async (_intent, context) => {
        await context.checkDestination({ kind: 'host', id: 'hill.test' });

        return null;
      },
      record: () => Promise.resolve(),
    },
  });

  const testHost = await startTestHost({
    features: [kit.feature({ operations: { 'kite.fly': fly } })],
    policy: (_wired, input) =>
      input.impact.destinations.some((place) => place.id === 'hill.test')
        ? Promise.reject(new Error('the rules table was busy'))
        : Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } }),
  });

  return { ...testHost, you: testHost.capability() };
}

test('it leaves the result unknown, and records no ruling, when the policy fails on a place an attempt found', async () => {
  const ctx = await setupTest();

  await ctx.you.act('kite.fly', { field: 'meadow' });

  await waitFor(async () => {
    const listed = await ctx.you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', listed.kind);

    expect(listed.value.map((question) => question.reason.kind)).toStrictEqual(['unknown-send']);
  });

  const rulings = await ctx.store.withReadTransaction((tx) =>
    KERNEL_OWNER.toTables(tx)
      .selectFrom('kernel_rulings')
      .select(['ruling'])
      .where('check', '=', 'attempt')
      .execute(),
  );

  expect(rulings).toStrictEqual([{ ruling: 'allow' }]);
});
