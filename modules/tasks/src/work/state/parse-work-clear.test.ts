import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { TASK_KINDS } from '../constants.ts';
import { parseWorkClear } from './parse-work-clear.ts';
import type { WorkClear } from './parse-work-clear.ts';

test.each<WorkClear>([
  {
    kind: TASK_KINDS.created,
    clear: {
      isOngoing: true,
      actions: [{ name: 'shed.dig', source: 'nixie' }],
      context: { persona: true, memory: false },
      limits: { turns: null, dollars: 2 },
    },
  },
  {
    kind: TASK_KINDS.created,
    clear: {
      isOngoing: false,
      actions: null,
      context: { persona: true, memory: true },
      limits: { turns: 5, dollars: null },
    },
  },
  {
    kind: TASK_KINDS.runOpened,
    clear: { taskID: 'task-1', threadID: 'thread-1', limits: { turns: 5, dollars: null } },
  },
  { kind: TASK_KINDS.replied, clear: { runID: 'run-1' } },
  { kind: TASK_KINDS.runEnded, clear: { outcome: 'failed' } },
  { kind: TASK_KINDS.ended, clear: { state: 'skipped' } },
  { kind: TASK_KINDS.skipped, clear: { waitID: 'wait-1', reason: 'running' } },
  { kind: TASK_KINDS.waitBroken, clear: { reason: 'held' } },
  { kind: TASK_KINDS.metered, clear: { turns: 1, dollars: 0.5 } },
  { kind: TASK_KINDS.limitReached, clear: { meter: 'no-price' } },
  { kind: TASK_KINDS.limitsRaised, clear: { limits: { turns: 9, dollars: null } } },
  { kind: TASK_KINDS.limitsRaised, clear: { limits: null } },
  {
    kind: TASK_KINDS.toolGone,
    clear: { runID: 'run-1', actions: [{ name: 'garden.dig', source: 'server' }] },
  },
  { kind: TASK_KINDS.transcriptErased, clear: { threadID: 'thread-1' } },
])('it reads a well-formed $kind', (event) => {
  const clear = 'clear' in event ? event.clear : {};

  expect(parseWorkClear(event.kind, clear)).toStrictEqual(event);
});

test.each([[TASK_KINDS.ending], [TASK_KINDS.waitSet], [TASK_KINDS.woken]])(
  'it takes nothing from the clear of %s',
  (kind) => {
    expect(parseWorkClear(kind, { stale: true })).toStrictEqual({ kind });
  },
);

test('it drops a field it does not know at each level', () => {
  const event = parseWorkClear('tasks.run-opened', {
    taskID: 'task-1',
    threadID: 'thread-1',
    limits: { turns: 5, dollars: null, stale: true },
    stale: true,
  });

  expect(event).toStrictEqual({
    kind: 'tasks.run-opened',
    clear: { taskID: 'task-1', threadID: 'thread-1', limits: { turns: 5, dollars: null } },
  });
});

test.each([
  ['tasks.created', { isOngoing: false }, 'actions'],
  [
    'tasks.created',
    { isOngoing: false, actions: [{ name: 'a', source: 'shop' }] },
    'actions.0.source',
  ],
  [
    'tasks.created',
    { isOngoing: false, actions: null, context: { persona: true } },
    'context.memory',
  ],
  [
    'tasks.created',
    {
      isOngoing: false,
      actions: null,
      context: { persona: true, memory: true },
      limits: { turns: 5 },
    },
    'limits.dollars',
  ],
  ['tasks.run-opened', { taskID: 'task-1', threadID: 'thread-1' }, 'limits'],
  ['tasks.replied', {}, 'runID'],
  ['tasks.run-ended', { outcome: 'lost' }, 'outcome'],
  ['tasks.ended', { state: 'open' }, 'state'],
  ['tasks.skipped', { waitID: 'wait-1', reason: 'late' }, 'reason'],
  ['tasks.wait-broken', {}, 'reason'],
  ['tasks.metered', { turns: 1 }, 'dollars'],
  ['tasks.limit-reached', { meter: 'words' }, 'meter'],
  ['tasks.limits-raised', {}, 'limits'],
  ['tasks.tool-gone', { runID: 'run-1' }, 'actions'],
  ['tasks.transcript-erased', { threadID: 4 }, 'threadID'],
])('it refuses %s with %o, and names the field', (kind, clear, field) => {
  expect(() => parseWorkClear(kind, clear)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});

test('it refuses a kind that is no tasks event', () => {
  expect(() => parseWorkClear('tasks.renamed', {})).toThrow(
    'tasks.renamed is not a tasks event kind',
  );
});
