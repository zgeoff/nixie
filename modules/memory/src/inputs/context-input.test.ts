import { expect, test } from 'bun:test';
import { contextInput } from './context-input.ts';

test('it keeps the end of a long turn and the start of long changes, and counts an emoji as one character', () => {
  const parsed = contextInput.parse({
    threadID: 'thread-1',
    opens: false,
    text: `start${'🌧'.repeat(2000)}`,
    given: [],
    relatedTo: `${'🌧'.repeat(2000)}end`,
  });

  expect({ text: parsed.text, relatedTo: parsed.relatedTo }).toStrictEqual({
    text: '🌧'.repeat(2000),
    relatedTo: '🌧'.repeat(2000),
  });
});
