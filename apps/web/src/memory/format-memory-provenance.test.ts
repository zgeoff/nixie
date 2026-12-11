import { expect, test } from 'bun:test';
import { formatMemoryProvenance } from './format-memory-provenance';

test.each([
  ['owner', 'owner', 'you wrote it, from your own words'],
  ['owner', 'untrusted', 'you wrote it, from outside content'],
  ['conversation', 'owner', 'by the conversation, from your own words'],
  ['task', 'owner_data', 'by a task, from your data'],
  ['lapse', 'untrusted', 'by its end time, from outside content'],
] as const)('it describes a version written by %s from %s', (origin, source, expected) => {
  expect(formatMemoryProvenance(origin, source)).toBe(expected);
});
