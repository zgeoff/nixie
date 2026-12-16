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

test('it reads a forget marker that names the process it was left in', () => {
  expect(parseTaskEvent('tasks.forgotten', { bootID: 'boot-1' })).toStrictEqual({
    kind: 'valid',
    input: { kind: 'tasks.forgotten', open: { bootID: 'boot-1' } },
  });
});

test('it refuses a forget marker that names no process', () => {
  expect(parseTaskEvent('tasks.forgotten', {})).toStrictEqual({
    kind: 'invalid',
    issue: 'tasks.forgotten needs a valid bootID',
  });
});

test('it reads the rest of a run that a stop cut', () => {
  expect(parseTaskEvent('tasks.rested', { state: 'stopped' })).toStrictEqual({
    kind: 'valid',
    input: { kind: 'tasks.rested', open: { state: 'stopped' } },
  });
});
