import { expect, test } from 'bun:test';
import { sourceField } from '../inputs/content-fields.ts';
import { formatSourceKinds } from './format-source-kinds.ts';

test.each([
  { types: [], action: null, expected: null },
  { types: ['threads.message'], action: null, expected: 'a message' },
  {
    types: ['threads.message', 'threads.message', 'kernel.action'],
    action: 'a web_fetch result',
    expected: 'a message and a web_fetch result',
  },
  { types: ['kernel.action'], action: null, expected: 'a tool result' },
  {
    types: ['notebook.entry', 'files.file', 'threads.message', 'kernel.action'],
    action: 'a web_fetch result',
    expected: 'an entry, a file and a message',
  },
])('it names the kinds of $types as $expected', (row) => {
  const sources = row.types.map((type, index) => ({
    source: sourceField.parse({ type, id: `source-${index}` }),
    words: type === 'kernel.action' ? row.action : 'never shown',
  }));

  expect(formatSourceKinds(sources)).toBe(row.expected);
});
