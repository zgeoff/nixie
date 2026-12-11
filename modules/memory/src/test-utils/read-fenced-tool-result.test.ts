import { expect, test } from 'bun:test';
import { readFencedToolResult } from './read-fenced-tool-result';

test('it reads the text inside the fence of an outside tool result', () => {
  const text =
    '<tool-result source="untrusted" fence="0a1b2c3d4e5f">\n{"result":{"text":"Buses run"}}\n</tool-result fence="0a1b2c3d4e5f">';

  expect(readFencedToolResult(text)).toBe('{"result":{"text":"Buses run"}}');
});

test.each([
  { name: 'text with no fence', text: '{"result":{"text":"Buses run"}}' },
  {
    name: 'a fence whose closing tag names another fence',
    text: '<tool-result source="untrusted" fence="0a1b2c3d4e5f">\nx\n</tool-result fence="ffffffffffff">',
  },
  { name: 'no text', text: null },
])('it reads null for $name', (row) => {
  expect(readFencedToolResult(row.text)).toBeNull();
});
