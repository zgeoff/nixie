import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { TASK_KINDS } from '../constants.ts';
import { buildMockDefinition } from '../test-utils/build-mock-definition.ts';
import { parseWorkClear } from './parse-work-clear.ts';
import type { WorkClear } from './parse-work-clear.ts';

test.each<Extract<WorkClear, { readonly clear: unknown }>>([
  {
    kind: TASK_KINDS.created,
    clear: { isOngoing: true, definition: buildMockDefinition(), startedBy: ['task-2', 'task-3'] },
  },
  {
    kind: TASK_KINDS.changed,
    clear: {
      fields: ['model', 'skills', 'accounts'],
      definition: {
        ...buildMockDefinition(),
        actions: null,
        model: 'Careful',
        skills: ['tiles'],
        accounts: [{ type: 'mail.account', id: 'work' }],
        ownNotes: true,
        onlyUses: [{ type: 'mail.account', in: ['work'] }],
        startsOn: 'time.repeats',
      },
      askedBy: null,
    },
  },
  {
    kind: TASK_KINDS.undone,
    clear: { changeID: 'event-1', isReopened: true, threadID: 'tasks/task-1/b' },
  },
  {
    kind: TASK_KINDS.runOpened,
    clear: {
      taskID: 'task-1',
      threadID: 'thread-1',
      limits: { turns: 5, dollars: null },
      startedBy: { on: 'time.at', dueAtMs: 1000, isLate: false },
      isCardHeld: true,
    },
  },
  {
    kind: TASK_KINDS.runRenewed,
    clear: { taskID: 'task-1', limits: { turns: null, dollars: 2 } },
  },
  { kind: TASK_KINDS.cardSet, clear: { card: 'waiting' } },
  {
    kind: TASK_KINDS.changeWaits,
    clear: {
      fields: ['places', 'turns'],
      definition: buildMockDefinition(),
      cause: [{ type: 'threads.thread', id: 'conversation' }],
      undoes: null,
    },
  },
  { kind: TASK_KINDS.changeDropped, clear: {} },
  { kind: TASK_KINDS.starterFreed, clear: {} },
  {
    kind: TASK_KINDS.asked,
    clear: { taskID: 'task-1', asked: 'conversation', messageKey: 'action-1' },
  },
  { kind: TASK_KINDS.askClosed, clear: { asked: 'task-2', why: 'ended', isUnheard: false } },
  {
    kind: TASK_KINDS.messageKept,
    clear: { from: 'task-2', by: 'task', threadID: 'thread-2', actionID: 'action-1' },
  },
  { kind: TASK_KINDS.waitSet, clear: { waitID: 'wait-1' } },
  { kind: TASK_KINDS.replied, clear: { runID: 'run-1' } },
  { kind: TASK_KINDS.runEnded, clear: { outcome: 'failed' } },
  { kind: TASK_KINDS.ended, clear: { state: 'skipped' } },
  { kind: TASK_KINDS.skipped, clear: { waitID: 'wait-1', reason: 'working' } },
  { kind: TASK_KINDS.waitBroken, clear: { reason: 'held' } },
  { kind: TASK_KINDS.metered, clear: { turns: 1, dollars: 0.5 } },
  { kind: TASK_KINDS.reported, clear: { replyID: 'reply-1' } },
  { kind: TASK_KINDS.limitReached, clear: { meter: 'no-price' } },
  { kind: TASK_KINDS.limitsRaised, clear: { limits: { turns: 9, dollars: null } } },
  { kind: TASK_KINDS.limitsRaised, clear: { limits: null } },
  {
    kind: TASK_KINDS.toolGone,
    clear: { runID: 'run-1', actions: [{ name: 'garden.dig', source: 'server' }] },
  },
  { kind: TASK_KINDS.transcriptErased, clear: { threadID: 'thread-1' } },
])('it reads a well-formed $kind', (event) => {
  expect(parseWorkClear(event.kind, event.clear)).toStrictEqual(event);
});

test.each([[TASK_KINDS.ending], [TASK_KINDS.woken]])(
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
    startedBy: null,
    isCardHeld: false,
    stale: true,
  });

  expect(event).toStrictEqual({
    kind: 'tasks.run-opened',
    clear: {
      taskID: 'task-1',
      threadID: 'thread-1',
      limits: { turns: 5, dollars: null },
      startedBy: null,
      isCardHeld: false,
    },
  });
});

test.each([
  ['tasks.created', { isOngoing: false }, 'definition'],
  [
    'tasks.created',
    { isOngoing: false, definition: { ...buildMockDefinition(), actions: undefined } },
    'definition.actions',
  ],
  [
    'tasks.created',
    { isOngoing: false, definition: { ...buildMockDefinition(), onlyUses: undefined } },
    'definition.onlyUses',
  ],
  [
    'tasks.changed',
    { fields: [], definition: { ...buildMockDefinition(), limits: { turns: 5, uses: {} } } },
    'definition.limits.dollars',
  ],
  ['tasks.undone', { changeID: 'event-1', isReopened: true }, 'threadID'],
  ['tasks.asked', { taskID: 'task-1' }, 'asked'],
  ['tasks.ask-closed', { asked: 'task-2', why: 'bored', isUnheard: false }, 'why'],
  ['tasks.message-kept', { from: null, by: 'nobody', actionID: 'action-1' }, 'by'],
  ['tasks.wait-set', {}, 'waitID'],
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
