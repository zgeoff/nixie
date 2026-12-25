import { expect, test } from 'bun:test';
import { escapeControls } from './escape-controls.ts';

test.each([
  ['an escape sequence', 'shed\u001B[2Jgone', String.raw`shed\u001b[2Jgone`],
  ['the one-character form of its start', 'shed\u009B2Jgone', String.raw`shed\u009b2Jgone`],
  ['a line break and a return', 'shed\r\nrefused', String.raw`shed\u000d\u000arefused`],
  ['a delete', 'shed\u007F', String.raw`shed\u007f`],
  ['a line separator', 'shed\u2028gone', String.raw`shed\u2028gone`],
  ['a turn of the direction', 'shed\u202Egone', String.raw`shed\u202egone`],
])('it escapes %s', (_name, line, escaped) => {
  expect(escapeControls(line)).toBe(escaped);
});

test('it leaves accents, emoji and quotes as they are', () => {
  expect(escapeControls('Café 🌱 "shed"')).toBe('Café 🌱 "shed"');
});

test('it leaves a line of JSON that reads back as the same value', () => {
  const value = { name: 'shed\u009B2J\u202E\u001B\n' };
  const line = escapeControls(JSON.stringify(value));

  expect(JSON.parse(line)).toStrictEqual(value);
});
