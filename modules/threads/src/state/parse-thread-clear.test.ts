import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseThreadClear } from './parse-thread-clear.ts';
import type { ThreadClear } from './parse-thread-clear.ts';

test.each<Extract<ThreadClear, { readonly clear: object }>>([
  {
    kind: 'threads.opened',
    clear: {
      feature: 'desk',
      kind: 'desk',
      cause: [{ type: 'tasks.task', id: 't-1' }],
      startedBy: 'home',
      withheld: ['notes.dig'],
      inheritedUses: [{ type: 'skills.skill', in: ['s-1'] }],
    },
  },
  {
    kind: 'threads.opened',
    clear: {
      feature: 'desk',
      kind: 'desk',
      cause: [],
      startedBy: null,
      withheld: [],
      inheritedUses: [],
    },
  },
  {
    kind: 'threads.run-began',
    clear: {
      run: { type: 'desk.run', id: 'r-1' },
      operations: ['notes.dig'],
      onlyUses: [{ type: 'skills.skill', in: ['s-1'] }],
    },
  },
  {
    kind: 'threads.run-began',
    clear: { run: { type: 'desk.run', id: 'r-1' }, operations: null, onlyUses: [] },
  },
  { kind: 'threads.finished', clear: { state: 'ended' } },
  {
    kind: 'threads.delivered',
    clear: {
      threadID: 'home',
      type: 'letters.arrived',
      sender: 'letters',
      keyDigest: 'd-1',
      from: { kind: 'feature', id: 'letters', actionID: null },
      wakes: true,
      wakesAtMs: 0,
      wakesInRow: 0,
      actionID: null,
      isHeld: false,
      isForUser: false,
    },
  },
  { kind: 'threads.said', clear: { threadID: 'home', sender: 'desk' } },
  { kind: 'threads.awaited', clear: { actionIDs: ['a-1'] } },
  {
    kind: 'threads.step-woken',
    clear: { messageID: 'm-1', type: 'letters.arrived', wakesInRow: 1 },
  },
  { kind: 'threads.taken', clear: { messageIDs: ['m-1'] } },
  {
    kind: 'threads.step-ended',
    clear: { nextAtMs: null, heardInterrupt: true, isTurnOpen: false },
  },
  {
    kind: 'threads.step-ended',
    clear: { nextAtMs: 1000, heardInterrupt: false, isTurnOpen: true },
  },
  {
    kind: 'threads.opened',
    clear: {
      feature: 'scripts',
      kind: 'scripts',
      cause: [],
      startedBy: 'home',
      withheld: [],
      inheritedUses: [],
      followed: {
        kind: 'desk',
        operations: ['notes.dig'],
        limits: [{ run: { type: 'desk.run', id: 'r-1' }, maxActions: { 'notes.dig': 3 } }],
      },
    },
  },
  {
    kind: 'threads.run-began',
    clear: {
      run: { type: 'desk.run', id: 'r-1' },
      operations: null,
      onlyUses: [],
      maxActions: { 'notes.dig': 3 },
    },
  },
  { kind: 'threads.heard', clear: { threadID: 'home', sender: 'calls' } },
  {
    kind: 'threads.action-counted',
    clear: { runs: [{ type: 'desk.run', id: 'r-1' }], operation: 'notes.dig', keyDigest: 'd-1' },
  },
  {
    kind: 'threads.action-settled',
    clear: {
      runs: [{ type: 'desk.run', id: 'r-1' }],
      operation: 'notes.dig',
      keyDigest: 'd-1',
      isKept: false,
    },
  },
  {
    kind: 'threads.restored',
    clear: {
      copiedAtMs: 1000,
      threads: [
        { threadID: 'home', kind: 'desk', hasOpenRun: true, hasOpenStep: false, openActions: 2 },
      ],
    },
  },
])('it reads a well-formed $kind', (event) => {
  expect(parseThreadClear(event.kind, { ...event.clear })).toStrictEqual(event);
});

test.each(['threads.interrupted', 'threads.dropped'])(
  'it reads %s, which keeps nothing',
  (kind) => {
    const event: unknown = parseThreadClear(kind, {});

    expect(event).toStrictEqual({ kind });
  },
);

test('it drops a field it does not know, at every level', () => {
  const event = parseThreadClear('threads.run-began', {
    run: { type: 'desk.run', id: 'r-1', stale: true },
    operations: null,
    onlyUses: [{ type: 'skills.skill', in: ['s-1'], stale: true }],
    stale: true,
  });

  expect(event).toStrictEqual({
    kind: 'threads.run-began',
    clear: {
      run: { type: 'desk.run', id: 'r-1' },
      operations: null,
      onlyUses: [{ type: 'skills.skill', in: ['s-1'] }],
    },
  });
});

test.each([
  [
    'threads.opened',
    { feature: 'desk', kind: 'desk', cause: [], startedBy: null, inheritedUses: [] },
    'withheld',
  ],
  [
    'threads.opened',
    { feature: 'desk', kind: 'desk', cause: [], startedBy: null, withheld: [] },
    'inheritedUses',
  ],
  [
    'threads.opened',
    { feature: 'desk', kind: 'desk', cause: [{ type: 'tasks.task' }] },
    'cause.0.id',
  ],
  ['threads.run-began', { run: { type: 'desk.run', id: 'r-1' }, onlyUses: [] }, 'operations'],
  ['threads.run-began', { run: { type: 'desk.run', id: 'r-1' }, operations: null }, 'onlyUses'],
  ['threads.finished', { state: 'resting' }, 'state'],
  ['threads.delivered', { threadID: 'home' }, 'type'],
  ['threads.said', { threadID: 'home' }, 'sender'],
  ['threads.awaited', {}, 'actionIDs'],
  [
    'threads.step-woken',
    { messageID: 'm-1', type: 'letters.arrived', wakesInRow: -1 },
    'wakesInRow',
  ],
  ['threads.taken', { messageIDs: [7] }, 'messageIDs.0'],
  ['threads.step-ended', { nextAtMs: null }, 'heardInterrupt'],
  ['threads.step-ended', { nextAtMs: null, heardInterrupt: false }, 'isTurnOpen'],
  ['threads.heard', { threadID: 'home' }, 'sender'],
  ['threads.action-counted', { runs: [], operation: 'notes.dig' }, 'keyDigest'],
  ['threads.action-settled', { runs: [], operation: 'notes.dig', keyDigest: 'd-1' }, 'isKept'],
  ['threads.restored', { copiedAtMs: 1000 }, 'threads'],
  ['threads.opened', null, 'content'],
])('it refuses %s with %o, and names the field', (kind, clear, field) => {
  expect(() => parseThreadClear(kind, clear)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});

test("it refuses a kind that is no thread's event", () => {
  expect(() => parseThreadClear('threads.wait-set', {})).toThrow(
    'threads.wait-set is not a threads event kind',
  );
});
