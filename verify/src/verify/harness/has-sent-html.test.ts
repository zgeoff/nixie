import { expect, test } from 'bun:test';
import { hasSentHTML } from './has-sent-html';

test.each([
  {
    name: 'a plain text mail',
    mail: { mimeType: 'text/plain', parts: [] },
    expected: false,
  },
  {
    name: 'a plain text mail with a file',
    mail: {
      mimeType: 'multipart/mixed',
      parts: [
        { mimeType: 'text/plain', parts: [] },
        { mimeType: 'text/csv', parts: [] },
      ],
    },
    expected: false,
  },
  {
    name: 'a mail with an HTML part beside its text',
    mail: {
      mimeType: 'multipart/alternative',
      parts: [
        { mimeType: 'text/plain', parts: [] },
        { mimeType: 'text/html', parts: [] },
      ],
    },
    expected: true,
  },
  {
    name: 'a mail with an HTML part and a file',
    mail: {
      mimeType: 'multipart/mixed',
      parts: [
        {
          mimeType: 'multipart/alternative',
          parts: [
            { mimeType: 'text/plain', parts: [] },
            { mimeType: 'text/html', parts: [] },
          ],
        },
        { mimeType: 'text/csv', parts: [] },
      ],
    },
    expected: true,
  },
])('#hasSentHTML answers $expected for $name', (row) => {
  expect(hasSentHTML(row.mail)).toBe(row.expected);
});
