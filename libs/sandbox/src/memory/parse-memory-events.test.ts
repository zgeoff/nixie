import { expect, test } from 'bun:test';
import { parseMemoryEvents } from './parse-memory-events.ts';

test.each([
  ['a full memory.events', 'low 0\nhigh 0\nmax 4\noom 2\noom_kill 2\noom_group_kill 0\n', 2],
  ['a count of 0', 'oom_kill 0\n', 0],
])('it reads the oom_kill count of %s', (_name, text, kills) => {
  expect(parseMemoryEvents(text)).toStrictEqual({ kind: 'count', kills });
});

test.each([
  ['only oom_group_kill', 'oom 1\noom_group_kill 5\n'],
  ['a line that only ends in oom_kill and a number', 'xoom_kill 3\noom_kill 3 extra\n'],
  ['empty text', ''],
])('it reports %s as unsupported', (_name, text) => {
  expect(parseMemoryEvents(text)).toStrictEqual({ kind: 'unsupported' });
});
