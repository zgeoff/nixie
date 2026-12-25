import { expect, test } from 'bun:test';
import { formatMailMatch } from './format-mail-match.ts';
import { mailMatch } from './mail-match.ts';

test.each([
  [{}, 'mail'],
  [{ from: ['@seeds.example'], subject: 'order' }, 'mail from @seeds.example, subject "order"'],
  [{ from: ['a@x.example', '@owner'] }, 'mail from a@x.example or @owner'],
  [{ threadID: 'thread-1' }, 'mail, in one mail thread'],
])('it says what a wait for %j asks for', (match, words) => {
  expect(formatMailMatch(mailMatch.parse(match))).toBe(words);
});
