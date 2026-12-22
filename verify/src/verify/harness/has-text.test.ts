import { expect, test } from 'bun:test';
import { hasText } from './has-text.ts';

test.each([
  { name: 'a quote', text: 'Say "hello"' },
  { name: 'a backslash', text: String.raw`C:\tides` },
  { name: 'a newline', text: 'High at six\nLow at noon' },
])('it finds text with $name inside a message block', (row) => {
  const body = {
    messages: [{ role: 'user', content: [{ type: 'text', text: `Note: ${row.text}.` }] }],
  };

  expect(hasText(body, row.text)).toBe(true);
});

test('it finds no text that the request lacks', () => {
  const body = { system: 'Be brief.', messages: [{ role: 'user', content: 'Where is it?' }] };

  expect(hasText(body, 'heron')).toBe(false);
});
