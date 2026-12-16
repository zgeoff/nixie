import { expect, test } from 'bun:test';
import type { Parsed } from '@heynixie/core';
import type { TaskEvent } from '../types.ts';
import { parseTaskEvent } from './parse-task-event.ts';

test('it reads a start with its digests and tools', () => {
  expect(
    parseTaskEvent('tasks.started', { nameDigest: 'a1', briefDigest: 'b2', tools: ['notes_list'] }),
  ).toStrictEqual({
    kind: 'valid',
    input: {
      kind: 'tasks.started',
      open: { nameDigest: 'a1', briefDigest: 'b2', tools: ['notes_list'] },
    },
  });
});

test.each([
  ['tasks.started', { nameDigest: 'a1', briefDigest: 'b2', tools: [1] }],
  ['tasks.replied', { key: 'k', final: 'yes' }],
  ['tasks.ended', { state: 'running' }],
  ['tasks.renamed', {}],
])('it refuses %s with %j', (kind, open) => {
  expect(parseTaskEvent(kind, open)).toMatchObject({ kind: 'invalid' });
});

test('it reads an end in each ended state', () => {
  expect(
    ['done', 'failed', 'interrupted', 'stopped'].map((state) =>
      parseTaskEvent('tasks.ended', { state }),
    ),
  ).toSatisfyAll((parsed: Parsed<TaskEvent>) => parsed.kind === 'valid');
});
