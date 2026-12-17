import { expect, test } from 'bun:test';
import { pickReceipt } from './pick-receipt.ts';

test('it returns the receipt of an accepted delivery', () => {
  expect(pickReceipt({ kind: 'accepted', receipt: 'm-1' })).toBe('m-1');
});

test('it throws with the reason when the delivery waits', () => {
  expect(() => pickReceipt({ kind: 'wait', reason: 'the inbox is busy' })).toThrowWithMessage(
    Error,
    /the inbox is busy/u,
  );
});
