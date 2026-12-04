import { expect, test } from 'bun:test';
import { readSentText } from './read-sent-text';

function setupTest() {
  const text = {
    mimeType: 'text/plain',
    filename: '',
    bytes: new TextEncoder().encode('Hello.'),
    parts: [],
  };

  const html = {
    mimeType: 'text/html',
    filename: '',
    bytes: new TextEncoder().encode('<p>Hello.</p>'),
    parts: [],
  };

  return { text, html };
}

test('#readSentText reads a plain mail', () => {
  const ctx = setupTest();

  expect(readSentText(ctx.text)).toBe('Hello.');
});

test('#readSentText reads the plain part of a mail that has an HTML part too', () => {
  const ctx = setupTest();

  const mixed = {
    mimeType: 'multipart/alternative',
    filename: '',
    bytes: new Uint8Array(0),
    parts: [ctx.text, ctx.html],
  };

  expect(readSentText(mixed)).toBe('Hello.');
});

test('#readSentText skips a text file that the mail attaches', () => {
  const ctx = setupTest();

  const notes = {
    mimeType: 'text/plain',
    filename: 'notes.txt',
    bytes: new TextEncoder().encode('Attached notes.'),
    parts: [],
  };

  const mixed = {
    mimeType: 'multipart/mixed',
    filename: '',
    bytes: new Uint8Array(0),
    parts: [notes, ctx.text],
  };

  expect(readSentText(mixed)).toBe('Hello.');
});
