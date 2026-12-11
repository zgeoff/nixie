import { expect, test } from 'bun:test';
import { hasMessageID } from './has-message-id';

test.each([
  [
    'the header names the ID',
    'Message-ID: <a1@mail.example.org>\r\nSubject: Hi\r\n\r\nHi.\r\n',
    true,
  ],
  ['the header name is in lower case', 'message-id: <a1@mail.example.org>\r\n\r\nHi.\r\n', true],
  ['the header names another ID', 'Message-ID: <a2@mail.example.org>\r\n\r\nHi.\r\n', false],
  [
    'only the body quotes the ID',
    'Subject: Hi\r\n\r\nMessage-ID: <a1@mail.example.org>\r\n',
    false,
  ],
  ['the mail has no Message-ID', 'Subject: Hi\r\n\r\nHi.\r\n', false],
])('it answers whether %s matches', (_case, raw, isMatch) => {
  expect(hasMessageID(new TextEncoder().encode(raw), 'a1@mail.example.org')).toBe(isMatch);
});
