import { expect, test } from 'bun:test';
import type { Parsed } from '../types.ts';
import { parseTaskEvent } from './parse-task-event.ts';
import type { TaskEvent } from './parse-task-event.ts';

test('it reads a start with its digests, tools, reach, starter and limits', () => {
  expect(
    parseTaskEvent('tasks.started', {
      nameDigest: 'a1',
      briefDigest: 'b2',
      tools: ['notes_list'],
      reach: ['notes.list'],
      starterThread: null,
      limits: { turns: 40, dollars: null },
    }),
  ).toStrictEqual({
    kind: 'valid',
    input: {
      kind: 'tasks.started',
      clear: {
        nameDigest: 'a1',
        briefDigest: 'b2',
        tools: ['notes_list'],
        reach: ['notes.list'],
        starterThread: null,
        limits: { turns: 40, dollars: null },
      },
    },
  });
});

test.each([
  [
    'tasks.started',
    {
      nameDigest: 'a1',
      briefDigest: 'b2',
      tools: [1],
      reach: [],
      starterThread: null,
      limits: { turns: null, dollars: null },
    },
  ],
  [
    'tasks.started',
    { nameDigest: 'a1', briefDigest: 'b2', tools: [], reach: [], starterThread: null },
  ],
  ['tasks.replied', { key: 'k', final: 'yes' }],
  ['tasks.ended', { state: 'running' }],
  ['tasks.renamed', {}],
  [
    'tasks.started',
    {
      nameDigest: 'a1',
      briefDigest: 'b2',
      tools: [],
      reach: [],
      starterThread: null,
      limits: { turns: null, dollars: null },
      hop: -1,
    },
  ],
  ['tasks.ended', { state: 'done', reportHop: 1.5 }],
  ['tasks.messaged', { from: 'a', to: 'b', hop: 1, state: 'queued', wakes: true }],
  ['tasks.messaged', { from: 'a', to: '', hop: 1, state: 'sent', wakes: true }],
  ['tasks.messaged', { from: 'a', to: 'b', hop: 1, state: 'sent', wakes: 'yes' }],
  ['tasks.limited', { hop: '3' }],
  ['tasks.read', { runEventID: 'run-1' }],
  ['tasks.metered', { runID: 'run-1', turns: 1, dollars: -0.5 }],
  ['tasks.limit-reached', { runID: 'run-1', meter: 'tokens' }],
  [
    'tasks.fired',
    {
      slotMs: 1,
      missedCount: 0,
      taskID: 'task-1',
      armed: { key: 'tasks/a', dueAtMs: null, zone: null },
    },
  ],
])('it refuses %s with %j', (kind, clear) => {
  expect(parseTaskEvent(kind, clear)).toMatchObject({ kind: 'invalid' });
});

test('it reads an end in each ended state', () => {
  expect(
    ['done', 'failed', 'interrupted', 'stopped'].map((state) =>
      parseTaskEvent('tasks.ended', { state }),
    ),
  ).toSatisfyAll((parsed: Parsed<TaskEvent>) => parsed.kind === 'valid');
});

test('it reads a forget marker that names the task and the process it was left in', () => {
  expect(parseTaskEvent('tasks.forgotten', { taskID: 'task-1', bootID: 'boot-1' })).toStrictEqual({
    kind: 'valid',
    input: { kind: 'tasks.forgotten', clear: { taskID: 'task-1', bootID: 'boot-1' } },
  });
});

test('it refuses a forget marker that names no process', () => {
  expect(parseTaskEvent('tasks.forgotten', { taskID: 'task-1' })).toStrictEqual({
    kind: 'invalid',
    issue: 'tasks.forgotten needs a valid bootID',
  });
});

test('it refuses a kind that is not a tasks event', () => {
  expect(parseTaskEvent('tasks.renamed', {})).toStrictEqual({
    kind: 'invalid',
    issue: 'tasks.renamed is not a tasks event',
  });
});

test('it reads the rest of a run that a stop cut', () => {
  expect(parseTaskEvent('tasks.rested', { state: 'stopped' })).toStrictEqual({
    kind: 'valid',
    input: { kind: 'tasks.rested', clear: { state: 'stopped' } },
  });
});

test('it reads an end with the hop of the report it delivered', () => {
  expect(parseTaskEvent('tasks.ended', { state: 'done', reportHop: 3 })).toStrictEqual({
    kind: 'valid',
    input: { kind: 'tasks.ended', clear: { state: 'done', reportHop: 3 } },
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
      clear: { from: 'task-1', to: 'conversation', hop: 21, state: 'held', wakes: false },
    },
  });
});

test('it reads a notice that messages passed the hop limit', () => {
  expect(parseTaskEvent('tasks.limited', { hop: 21 })).toStrictEqual({
    kind: 'valid',
    input: { kind: 'tasks.limited', clear: { hop: 21 } },
  });
});

test("it reads how far a task's thread read its run's messages", () => {
  expect(
    parseTaskEvent('tasks.read', { runEventID: 'run-1', messageID: 'message-2' }),
  ).toStrictEqual({
    kind: 'valid',
    input: { kind: 'tasks.read', clear: { runEventID: 'run-1', messageID: 'message-2' } },
  });
});

test("it reads a run's metered use", () => {
  expect(
    parseTaskEvent('tasks.metered', { runID: 'run-1', turns: 0, dollars: 0.25 }),
  ).toStrictEqual({
    kind: 'valid',
    input: { kind: 'tasks.metered', clear: { runID: 'run-1', turns: 0, dollars: 0.25 } },
  });
});

test('it reads a queued slot judged again at its run end', () => {
  const clear = {
    slotMs: 1000,
    missedCount: 0,
    reason: 'not-a-slot',
    armed: { key: null, dueAtMs: null, zone: null },
    queued: true,
  } as const;

  expect(parseTaskEvent('tasks.skipped', clear)).toStrictEqual({
    kind: 'valid',
    input: { kind: 'tasks.skipped', clear },
  });
});
