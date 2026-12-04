import { expect, test } from 'bun:test';
import { hasSentHTML } from './has-sent-html';

test.each([
  {
    name: 'a plain text mail',
    mail: { mimeType: 'text/plain', parts: [], filename: '' },
    expected: false,
  },
  {
    name: 'a plain text mail with a file',
    mail: {
      mimeType: 'multipart/mixed',
      filename: '',
      parts: [
        { mimeType: 'text/plain', parts: [], filename: '' },
        { mimeType: 'text/csv', parts: [], filename: '' },
      ],
    },
    expected: false,
  },
  {
    name: 'a plain text mail with an attached HTML file',
    mail: {
      mimeType: 'multipart/mixed',
      filename: '',
      parts: [
        { mimeType: 'text/plain', filename: '', parts: [] },
        { mimeType: 'text/html', filename: 'notes.html', parts: [] },
      ],
    },
    expected: false,
  },
  {
    name: 'a mail with an HTML part beside its text',
    mail: {
      mimeType: 'multipart/alternative',
      filename: '',
      parts: [
        { mimeType: 'text/plain', parts: [], filename: '' },
        { mimeType: 'text/html', parts: [], filename: '' },
      ],
    },
    expected: true,
  },
  {
    name: 'a mail with an HTML part and a file',
    mail: {
      mimeType: 'multipart/mixed',
      filename: '',
      parts: [
        {
          mimeType: 'multipart/alternative',
          filename: '',
          parts: [
            { mimeType: 'text/plain', parts: [], filename: '' },
            { mimeType: 'text/html', parts: [], filename: '' },
          ],
        },
        { mimeType: 'text/csv', parts: [], filename: '' },
      ],
    },
    expected: true,
  },
])('#hasSentHTML answers $expected for $name', (row) => {
  expect(hasSentHTML(row.mail)).toBe(row.expected);
});
