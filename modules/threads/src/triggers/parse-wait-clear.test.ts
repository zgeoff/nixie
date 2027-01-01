import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseWaitClear } from './parse-wait-clear.ts';
import type { WaitClear } from './parse-wait-clear.ts';

test.each<Extract<WaitClear, { readonly clear: object }>>([
  {
    kind: 'threads.wait-set',
    clear: {
      owner: 'asker',
      feature: 'chores',
      key: 'water',
      threadID: 'home',
      on: 'clock.daily',
      kind: 'chores',
      operations: ['clock.daily'],
      ceiling: { kind: 'desk', withheld: ['notes.dig'] },
      onlyUses: [{ type: 'letters.box', in: ['blue'] }],
      cause: [{ type: 'threads.thread', id: 'home' }],
      sinceMs: 1000,
      untilMs: 2000,
      windowMs: 60,
    },
  },
  {
    kind: 'threads.wait-set',
    clear: {
      owner: 'thread',
      feature: 'chores',
      key: 'water',
      threadID: null,
      targetID: 'garden',
      agentID: null,
      on: 'clock.daily',
      kind: 'chores',
      operations: null,
      ceiling: null,
      onlyUses: [],
      cause: [],
      sinceMs: 1000,
      untilMs: null,
      windowMs: 0,
    },
  },
  {
    kind: 'threads.wait-heard',
    clear: { keyDigest: 'd-1', threadID: 'home', wakeAtMs: 1000, refused: null },
  },
  {
    kind: 'threads.wait-heard',
    clear: { keyDigest: 'd-1', threadID: null, wakeAtMs: null, refused: 'ended' },
  },
  { kind: 'threads.wait-gone', clear: { goneSinceMs: 1000 } },
  { kind: 'threads.wait-gone', clear: { goneSinceMs: null } },
  { kind: 'threads.wait-until-set', clear: { untilMs: 2000 } },
  { kind: 'threads.wait-broken', clear: { reason: 'match' } },
  { kind: 'threads.wait-broken', clear: { reason: null } },
])('it reads a well-formed $kind', (event) => {
  expect(parseWaitClear(event.kind, { ...event.clear })).toStrictEqual(event);
});

test('it reads threads.wait-ended, which keeps nothing', () => {
  expect(parseWaitClear('threads.wait-ended', {})).toStrictEqual({ kind: 'threads.wait-ended' });
});

test('it drops a field it does not know', () => {
  const event = parseWaitClear('threads.wait-gone', { goneSinceMs: null, stale: true });

  expect(event).toStrictEqual({ kind: 'threads.wait-gone', clear: { goneSinceMs: null } });
});

test.each([
  [
    'threads.wait-set',
    {
      owner: 'asker',
      feature: 'chores',
      key: 'water',
      threadID: 'home',
      on: 'clock.daily',
      kind: 'chores',
      ceiling: null,
    },
    'operations',
  ],
  [
    'threads.wait-set',
    {
      owner: 'asker',
      feature: 'chores',
      key: 'water',
      threadID: 'home',
      on: 'clock.daily',
      kind: 'chores',
      operations: null,
    },
    'ceiling',
  ],
  [
    'threads.wait-set',
    {
      owner: 'asker',
      feature: 'chores',
      key: 'water',
      threadID: 'home',
      on: 'clock.daily',
      kind: 'chores',
      operations: null,
      ceiling: { kind: 'desk' },
    },
    'ceiling.withheld',
  ],
  [
    'threads.wait-set',
    {
      owner: 'asker',
      feature: 'chores',
      key: 'water',
      threadID: 'home',
      on: 'clock.daily',
      kind: 'chores',
      operations: null,
      ceiling: null,
    },
    'onlyUses',
  ],
  [
    'threads.wait-set',
    {
      owner: 'thread',
      feature: 'chores',
      key: 'water',
      threadID: null,
      on: 'clock.daily',
      kind: 'chores',
      operations: null,
      ceiling: null,
      onlyUses: [],
      cause: [],
      sinceMs: 1000,
      untilMs: null,
      windowMs: 0,
    },
    'threadID',
  ],
  ['threads.wait-heard', { keyDigest: 'd-1', threadID: null, wakeAtMs: null }, 'refused'],
  ['threads.wait-gone', {}, 'goneSinceMs'],
  ['threads.wait-broken', { reason: 'bored' }, 'reason'],
  ['threads.wait-broken', null, 'content'],
])('it refuses %s with %o, and names the field', (kind, clear, field) => {
  expect(() => parseWaitClear(kind, clear)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});

test("it refuses a kind that is no wait's event", () => {
  expect(() => parseWaitClear('threads.opened', {})).toThrow(
    "threads.opened is not a wait's event kind",
  );
});
