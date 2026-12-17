import { expect, test } from 'bun:test';
import { pickMissingIntentStep } from './pick-missing-intent-step.ts';

test('it abandons a send with no effect whose intent was erased', () => {
  expect(pickMissingIntentStep('erased', true)).toStrictEqual({
    kind: 'end',
    outcome: { kind: 'abandoned', by: 'forget' },
  });
});

test('it fails a send with no effect whose intent no longer reads', () => {
  expect(pickMissingIntentStep('unreadable', true)).toStrictEqual({
    kind: 'end',
    outcome: { kind: 'failed', reason: 'intent-unreadable' },
  });
});

test.each([{ intent: 'erased' }, { intent: 'unreadable' }] as const)(
  'it asks the owner about a send that may have happened whose intent is $intent',
  (row) => {
    expect(pickMissingIntentStep(row.intent, false)).toStrictEqual({ kind: 'ask' });
  },
);
