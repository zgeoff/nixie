import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { KERNEL_OWNER } from '../../schema/kernel-owner.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { DestinationRuling } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<object>()({ name: 'kite', subjects: {}, migrations: [] });

  // What the attempt waits for before it checks the second place, and what each check answered.
  const answers: DestinationRuling[] = [];
  const flight = { land: () => Promise.resolve(), answers };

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
      uses: [],
      price: 0,
    }),
    describe: (input) => ({ sentence: `Fly to ${input.field}.`, fields: [] }),
    apply: (tx, input) => tx.send({ field: input.field }),
    send: {
      intent: z.object({ field: z.string() }),
      retry: { kind: 'never' },
      attempt: async (_intent, context) => {
        await flight.land();

        const answer = await context.checkDestination({ kind: 'host', id: 'hill.test' });

        flight.answers.push(answer);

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

  return { ...testHost, flight, you: testHost.capability() };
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

test('it denies a place that an attempt found once the action was forgotten while the attempt was out', async () => {
  const ctx = await setupTest();

  const out = Promise.withResolvers<undefined>();
  const landing = Promise.withResolvers<void>();

  ctx.flight.land = () => {
    out.resolve(undefined);

    return landing.promise;
  };

  const flown = await ctx.you.act('kite.fly', { field: 'meadow' });

  invariant(flown.kind === 'sending', flown.kind);

  await out.promise;

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: flown.actionID } });

  landing.resolve();

  await waitFor(() => {
    expect(ctx.flight.answers).toStrictEqual([
      { kind: 'deny', reason: 'the action or its input is gone' },
    ]);
  });
});
