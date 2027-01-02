import { expect, test } from 'bun:test';
import { formatPromptName } from './format-prompt-name.ts';

test.each([
  ['shared', 'Shared guidance'],
  ['compaction', 'Summaries'],
  ['call', 'Calls'],
  ['label', 'label'],
  ['constructor', 'constructor'],
])('it names the prompt %s as %s', (prompt, name) => {
  expect(formatPromptName(prompt)).toBe(name);
});
