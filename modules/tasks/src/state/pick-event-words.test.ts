import { expect, test } from 'bun:test';
import { parseRepliedPayload } from '../work/state/parse-replied-payload.ts';
import { pickEventWords } from './pick-event-words.ts';

test('it reads the words of an event that is still here', () => {
  const words = pickEventWords(
    { kind: 'present', payload: { text: 'Sown.' } },
    parseRepliedPayload,
  );

  expect(words).toStrictEqual({ text: 'Sown.' });
});

test.each([
  ['an erased event', { kind: 'erased', why: null } as const],
  ['a damaged event', { kind: 'damaged', detail: 'the seal is broken' } as const],
  ['an event that does not fit its kind', { kind: 'present', payload: { text: 4 } } as const],
  ['no event', undefined],
])('it gives null for %s', (_name, opened) => {
  expect(pickEventWords(opened, parseRepliedPayload)).toBeNull();
});

test('it throws on when the parser itself breaks', () => {
  expect(() =>
    pickEventWords({ kind: 'present', payload: {} }, () => {
      throw new RangeError('the parser broke');
    }),
  ).toThrowWithMessage(RangeError, 'the parser broke');
});
