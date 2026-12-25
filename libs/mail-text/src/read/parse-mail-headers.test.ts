import { expect, test } from 'bun:test';
import { parseMailHeaders } from './parse-mail-headers.ts';

test('it reads each value of a header, a folded one whole, and none of the body', () => {
  const raw = Buffer.from(
    'To: a@example.org,\r\n b@example.org\r\nReceived: one\r\nreceived: two\r\nSubject: Café\r\n\r\nBcc: c@example.org',
    'utf8',
  );

  expect([...parseMailHeaders(raw)]).toStrictEqual([
    ['to', ['a@example.org, b@example.org']],
    ['received', ['one', 'two']],
    ['subject', ['Café']],
  ]);
});
