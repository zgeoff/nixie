import { expect, test } from 'bun:test';
import { pickDoneValue } from './pick-done-value.ts';

type Sent =
  | { readonly kind: 'done'; readonly value: { readonly messageID: string } }
  | { readonly kind: 'failed'; readonly reason: string };

test('it returns the value of a done result', () => {
  const sent: Sent = { kind: 'done', value: { messageID: 'm-1' } };

  expect(pickDoneValue(sent)).toStrictEqual({ messageID: 'm-1' });
});

test('it throws with the result when the result is not done', () => {
  const sent: Sent = { kind: 'failed', reason: 'the shed is locked' };

  expect(() => pickDoneValue(sent)).toThrowWithMessage(Error, /the shed is locked/u);
});
