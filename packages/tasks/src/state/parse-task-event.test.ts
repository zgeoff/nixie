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
  ['tasks.started', { nameDigest: 'a1', briefDigest: 'b2', tools: [], hop: -1 }],
  ['tasks.ended', { state: 'done', reportHop: 1.5 }],
  ['tasks.messaged', { from: 'a', to: 'b', hop: 1, state: 'queued', wakes: true }],
  ['tasks.messaged', { from: 'a', to: '', hop: 1, state: 'sent', wakes: true }],
  ['tasks.messaged', { from: 'a', to: 'b', hop: 1, state: 'sent', wakes: 'yes' }],
  ['tasks.limited', { hop: '3' }],
  ['tasks.read', { runEventID: 'run-1' }],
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

test('it reads a start with the hop that led to it', () => {
  expect(
    parseTaskEvent('tasks.started', { nameDigest: 'a1', briefDigest: 'b2', tools: [], hop: 2 }),
  ).toStrictEqual({
    kind: 'valid',
    input: {
      kind: 'tasks.started',
      open: { nameDigest: 'a1', briefDigest: 'b2', tools: [], hop: 2 },
    },
  });
});

test('it reads an end with the hop of the report it delivered', () => {
  expect(parseTaskEvent('tasks.ended', { state: 'done', reportHop: 3 })).toStrictEqual({
    kind: 'valid',
    input: { kind: 'tasks.ended', open: { state: 'done', reportHop: 3 } },
  });
});

test('it reads a message held at the hop limit', () => {
  expect(
    parseTaskEvent('tasks.messaged', {
      from: 'task-1',
      to: 'conversation',
      hop: 21,
      state: 'held',
      wakes: false,
    }),
  ).toStrictEqual({
    kind: 'valid',
    input: {
      kind: 'tasks.messaged',
      open: { from: 'task-1', to: 'conversation', hop: 21, state: 'held', wakes: false },
    },
  });
});

test('it reads a notice that messages passed the hop limit', () => {
  expect(parseTaskEvent('tasks.limited', { hop: 21 })).toStrictEqual({
    kind: 'valid',
    input: { kind: 'tasks.limited', open: { hop: 21 } },
  });
});

test("it reads how far a task's thread read its run's messages", () => {
  expect(
    parseTaskEvent('tasks.read', { runEventID: 'run-1', messageID: 'message-2' }),
  ).toStrictEqual({
    kind: 'valid',
    input: { kind: 'tasks.read', open: { runEventID: 'run-1', messageID: 'message-2' } },
  });
});
