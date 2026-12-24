import { expect, test } from 'bun:test';
import { formatSourceKinds } from './format-source-kinds.ts';

test.each([
  [[], null],
  [['threads.message'], 'a message'],
  [['threads.message', 'threads.message', 'kernel.action'], "a message and a tool's result"],
  [
    ['notebook.entry', 'files.file', 'threads.message', 'kernel.action'],
    'an entry, a file and a message',
  ],
])('it names the kinds of %p as %p', (types, words) => {
  expect(formatSourceKinds(types)).toBe(words);
});
