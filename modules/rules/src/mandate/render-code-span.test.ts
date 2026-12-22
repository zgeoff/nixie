import { expect, test } from 'bun:test';
import { renderCodeSpan } from './render-code-span.ts';

test.each([
  ['plain text', 'subject', '`subject`'],
  ['text with one backtick', 'a`b', '`` a`b ``'],
  ['text with two backticks in a row', '``', '``` `` ```'],
])('it fences %s', (_title, text, expected) => {
  expect(renderCodeSpan(text)).toBe(expected);
});
