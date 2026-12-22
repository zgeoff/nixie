import { expect, test } from 'bun:test';
import { buildNarrowTx } from './build-narrow-tx.ts';

function setupTest() {
  return { wired: 'the handle', readPayload: () => 'leeks', forget: () => 'gone' };
}

test('it hands over what the service picked', () => {
  const ctx = setupTest();
  const narrow = buildNarrowTx('index', ctx, (tx) => ({ readPayload: tx.readPayload }));

  expect(narrow.readPayload()).toBe('leeks');
});

test('it refuses what the service did not pick', () => {
  const ctx = setupTest();
  const narrow = buildNarrowTx('index', ctx, (tx) => ({ readPayload: tx.readPayload }));

  expect(() => narrow.forget()).toThrowWithMessage(Error, /index service may not use forget/u);
});

test('it refuses the handle, even under a name the service made up for it', () => {
  const ctx = setupTest();
  const narrow = buildNarrowTx('index', ctx, () => ({ wired: 'anything' }));

  expect(() => narrow.wired).toThrowWithMessage(Error, /may not use wired/u);
});

test('it gives a service with no access nothing', () => {
  const ctx = setupTest();
  const narrow = buildNarrowTx('index', ctx, undefined);

  expect(() => narrow.readPayload()).toThrowWithMessage(Error, /may not use readPayload/u);
});
