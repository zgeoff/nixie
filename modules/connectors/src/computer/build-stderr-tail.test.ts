import { expect, test } from 'bun:test';
import { buildStderrTail, stderrTailChars } from './build-stderr-tail';

test.each([
  {
    name: 'keeps a short text whole and trims its ends',
    text: ' EADDRINUSE\n',
    tail: 'EADDRINUSE',
  },
  { name: 'gives an empty text as empty', text: '', tail: '' },
])('it $name', (row) => {
  expect(buildStderrTail(new TextEncoder().encode(row.text))).toBe(row.tail);
});

test('it keeps the last characters of a long text', () => {
  const text = `head${'x'.repeat(stderrTailChars)}end`;
  const tail = buildStderrTail(new TextEncoder().encode(text));

  expect([tail.length, tail.endsWith('xend'), tail.includes('head')]).toStrictEqual([
    stderrTailChars,
    true,
    false,
  ]);
});
