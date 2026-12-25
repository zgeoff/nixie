import { expect, test } from 'bun:test';
import { formatMailMatch } from './format-mail-match.ts';
import { mailMatch } from './mail-match.ts';

test.each([
  [{}, 'mail'],
  [{ from: ['@library.example'] }, 'mail from library.example'],
  [
    { from: ['sam@example.org', '@seeds.example'], subject: 'order' },
    'mail from sam@example.org or seeds.example, subject "order"',
  ],
  [{ threadID: 'one' }, 'mail, in one mail thread'],
  [{ answersID: 'one' }, 'an answer to a mail'],
])('it says what the wait for %j asks for', (asked, words) => {
  expect(formatMailMatch(mailMatch.parse({ accountID: 'account-1', ...asked }))).toBe(words);
});
