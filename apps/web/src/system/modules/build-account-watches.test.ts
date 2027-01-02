import { expect, test } from 'bun:test';
import { buildAccountWatches } from './build-account-watches.ts';
import { collectWatchedOperations } from './collect-watched-operations.ts';
import type { WebModule } from './types.ts';

function setupTest() {
  const accounts: WebModule<string> = {
    name: 'plans',
    accountRead: { operation: 'kernel.activity', events: ['plans.changed'] },
  };

  const feature: WebModule<string> = {
    name: 'paints',
    accountUse: {
      event: 'paints.choices',
      purpose: 'palette',
      read: 'kernel.actors',
      change: 'kernel.questions',
      choose: () => Promise.resolve({ operation: 'kernel.actors', input: {} }),
    },
  };

  return { accounts, feature };
}

test('it refreshes the settings after a permission change and the accounts after a new choice', () => {
  const ctx = setupTest();
  const watches = buildAccountWatches([ctx.accounts, ctx.feature]);

  expect([
    collectWatchedOperations(watches, 'plans.changed'),
    collectWatchedOperations(watches, 'paints.choices'),
  ]).toStrictEqual([['kernel.actors'], ['kernel.activity']]);
});

test('it adds no watches for a missing feature', () => {
  const ctx = setupTest();

  expect([buildAccountWatches([ctx.feature]), buildAccountWatches([ctx.accounts])]).toStrictEqual([
    [],
    [],
  ]);
});
