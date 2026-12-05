import { expect, onTestFinished, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { startTestDefinitions } from '@heynixie/definitions/test-utils';
import { featureBudgets } from '@heynixie/policy/budget';
import type { ListedEntry } from '@heynixie/vault';
import { readCardLifts } from './read-card-lifts';

async function setupTest() {
  const definitions = await startTestDefinitions();

  featureBudgets.reservePrefix('card-');

  featureBudgets.add('wallet', {
    list: () => [{ id: 'card-a1', counts: 'spend', limitMicros: 65_000_000, period: 'month' }],
    read: () =>
      Promise.resolve([
        { id: 'card-a1', counts: 'spend', limitMicros: 65_000_000, period: 'month' },
      ]),
  });

  onTestFinished(() => {
    featureBudgets.clear();
  });

  return {
    ...definitions,
    card: {
      account: 'a1',
      kind: 'card',
      label: 'travel card',
      group: 'household',
      isLocked: false,
      isAssistantOwned: false,
      origins: [],
      username: null,
      placeID: null,
      state: 'ready',
      currency: 'AUD',
      frameOrigins: [],
      budget: 'card-a1',
    } satisfies ListedEntry,
    liftRule:
      'pay-fonts:\n  outcome: allow\n  tools: [shop.order]\n  destinations: [fonts.example.com]\n  lift: { perAction: 20, budget: card-a1 }\n',
    writeRules: async (text: string) => {
      await mkdir(join(definitions.root, 'rules'), { recursive: true });

      await Bun.write(join(definitions.root, 'rules', 'cards.yaml'), text);
      await definitions.seed();
    },
  };
}

test('it lists the allow rule whose lift names the budget of a card', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(ctx.liftRule);

  const lifts = await readCardLifts(ctx.writer.db, [ctx.card], ctx.clock.now());

  expect(lifts).toStrictEqual([
    { card: 'a1', merchants: ['fonts.example.com'], perActionDollars: 20 },
  ]);
});

test('it lists no lift of a card that the vault forgot', async () => {
  const ctx = await setupTest();

  await ctx.writeRules(ctx.liftRule);

  const lifts = await readCardLifts(
    ctx.writer.db,
    [{ ...ctx.card, state: 'forgotten', label: null }],
    ctx.clock.now(),
  );

  expect(lifts).toStrictEqual([]);
});
