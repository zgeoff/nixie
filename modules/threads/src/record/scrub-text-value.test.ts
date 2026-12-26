import { expect, test } from 'bun:test';
import { scrubTextValue } from './scrub-text-value.ts';

test.each([
  ['after a secret', 'key marrow-bean-51 then peas', [24, 28], 'peas'],
  ['before a secret', 'peas then marrow-bean-51', [0, 4], 'peas'],
  ['around a secret', 'see key marrow-bean-51 now', [4, 22], 'key [secret removed]'],
  ['that starts inside a secret', 'key marrow-bean-51 now', [11, 22], '[secret removed] now'],
  ['that ends inside a secret', 'see marrow-bean-51 now', [0, 10], 'see [secret removed]'],
  ['inside a secret', 'key marrow-bean-51 now', [8, 12], '[secret removed]'],
] as const)('it moves a pasted span %s', (_place, text, [start, end], expected) => {
  const scrubbed = scrubTextValue({ text, pasted: [{ start, end, source: 'pasted' }] }, (whole) =>
    whole.replaceAll('marrow-bean-51', '[secret removed]'),
  );

  const shown = scrubbed?.pasted?.map((span) => scrubbed.text.slice(span.start, span.end));

  expect(shown).toStrictEqual([expected]);
});

test('it keeps two spans that share a secret apart', () => {
  const scrubbed = scrubTextValue(
    {
      text: 'key marrow-bean-51 now',
      pasted: [
        { start: 0, end: 10, source: 'pasted' },
        { start: 10, end: 22, source: 'dropped' },
      ],
    },
    (whole) => whole.replaceAll('marrow-bean-51', '[secret removed]'),
  );

  expect(scrubbed).toStrictEqual({
    text: 'key [secret removed] now',
    pasted: [
      { start: 0, end: 20, source: 'pasted' },
      { start: 20, end: 24, source: 'dropped' },
    ],
  });
});

test('it leaves a message with no secret, and one with no words, as it was', () => {
  const value = { text: 'peas', pasted: [{ start: 0, end: 4, source: 'pasted' as const }] };
  const scrubbed = [value, null].map((one) => scrubTextValue(one, (whole) => whole));

  expect(scrubbed).toStrictEqual([value, null]);
});
