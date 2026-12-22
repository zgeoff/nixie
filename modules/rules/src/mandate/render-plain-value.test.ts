import { expect, test } from 'bun:test';
import { renderPlainValue } from './render-plain-value.ts';

test.each([
  ['an operation as it is', 'notebook.write', 'notebook.write'],
  ['a host pattern as it is', '*.example.org', '*.example.org'],
  ['text that could read as two values in quotes', 'peas or beans', '"peas or beans"'],
  ['text with a quote inside, escaped', 'peas" or "beans', String.raw`"peas\" or \"beans"`],
  ['a pattern with its backslashes as they are', String.raw`^\d+$`, String.raw`"^\d+$"`],
  ['the word empty in quotes', 'empty', '"empty"'],
  ['empty text as the word empty', '', 'empty'],
])('it writes %s', (_title, text, expected) => {
  expect(renderPlainValue(text)).toBe(expected);
});
