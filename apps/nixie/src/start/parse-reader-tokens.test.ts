import { expect, test } from 'bun:test';
import { parseReaderTokens } from './parse-reader-tokens.ts';

test('it reads a token from each line, and passes over blank ones', () => {
  const first = 'a'.repeat(32);
  const second = 'b'.repeat(64);

  expect(parseReaderTokens(`${first}\n\n  ${second}  \r\n`)).toStrictEqual({
    kind: 'parsed',
    tokens: [first, second],
  });
});

test.each([
  ['short enough to guess', 'kitchen'],
  ['too long for a session check', 'a'.repeat(201)],
  ['two on one line', `${'a'.repeat(32)} ${'b'.repeat(32)}`],
])('it refuses a token %s by its line, and never repeats it', (_what, line) => {
  expect(parseReaderTokens(`${'c'.repeat(32)}\n${line}\n`)).toStrictEqual({
    kind: 'invalid',
    issue:
      'line 2 is no token: write each on a line of its own, in 32 to 200 letters, digits and . _ ~ + / = -',
  });
});
