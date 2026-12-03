import { expect, test } from 'bun:test';
import { readSentText } from './read-sent-text';

function setupTest() {
  const text = { mimeType: 'text/plain', bytes: new TextEncoder().encode('Hello.'), parts: [] };

  const html = {
    mimeType: 'text/html',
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
    bytes: new Uint8Array(0),
    parts: [ctx.text, ctx.html],
  };

  expect(readSentText(mixed)).toBe('Hello.');
});
