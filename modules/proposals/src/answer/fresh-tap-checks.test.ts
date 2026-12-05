import { expect, onTestFinished, test } from 'bun:test';
import type { FreshTapCheck } from './fresh-tap-checks';
import { freshTapChecks } from './fresh-tap-checks';

function setupTest() {
  onTestFinished(() => {
    freshTapChecks.clear();
  });

  const first: FreshTapCheck = {
    probeRow: () => Promise.resolve(null),
    probeAction: () => Promise.resolve(null),
    open: () => Promise.resolve(null),
    probeWanted: () => Promise.resolve(false),
    isHeld: () => false,
    drop: () => {},
  };

  return { first, second: { ...first } };
}

test('it holds the checks of two features together', () => {
  const ctx = setupTest();

  freshTapChecks.add('vault', ctx.first);
  freshTapChecks.add('wallet', ctx.second);

  expect(freshTapChecks.list()).toStrictEqual([ctx.first, ctx.second]);
});

test('it removes only the check that the feature added', () => {
  const ctx = setupTest();

  freshTapChecks.add('vault', ctx.first);
  freshTapChecks.add('wallet', ctx.second);
  freshTapChecks.remove('vault', ctx.first);

  expect(freshTapChecks.list()).toStrictEqual([ctx.second]);
});

test('it keeps the check of a later server when an earlier server removes its own', () => {
  const ctx = setupTest();

  freshTapChecks.add('vault', ctx.first);
  freshTapChecks.add('vault', ctx.second);
  freshTapChecks.remove('vault', ctx.first);

  expect(freshTapChecks.list()).toStrictEqual([ctx.second]);
});
