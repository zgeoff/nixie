import { expect, onTestFinished, test } from 'bun:test';
import { featureBudgets } from '@heynixie/policy/budget';
import { collectLiftFaults } from './collect-lift-faults';

function setupTest() {
  featureBudgets.reservePrefix('card-');

  featureBudgets.add('shelf', {
    list: () => [{ id: 'card-x1', counts: 'spend', limitMicros: 65_000_000, period: 'month' }],
    read: () =>
      Promise.resolve([
        { id: 'card-x1', counts: 'spend', limitMicros: 65_000_000, period: 'month' },
      ]),
  });

  onTestFinished(() => {
    featureBudgets.clear();
  });
}

test('it names a lift of a reserved budget that no feature lists', () => {
  setupTest();

  const faults = collectLiftFaults([
    { lift: { perAction: 10, budget: 'card-gone' } },
    { lift: { perAction: 10, budget: 'card-x1' } },
  ]);

  expect(faults).toStrictEqual(['rules.1.lift.budget: no budget card-gone exists']);
});

test('it leaves a lift of any other budget to the seed', () => {
  setupTest();

  const faults = collectLiftFaults([{ lift: { perAction: 10, budget: 'shopping-month' } }, {}]);

  expect(faults).toStrictEqual([]);
});

test('it names a lift of a reserved budget while no feature lists any', () => {
  featureBudgets.reservePrefix('card-');

  onTestFinished(() => {
    featureBudgets.clear();
  });

  const faults = collectLiftFaults([{ lift: { perAction: 10, budget: 'card-missing' } }]);

  expect(faults).toStrictEqual(['rules.1.lift.budget: no budget card-missing exists']);
});
