import { expect, test } from 'bun:test';
import { buildContextKey } from './build-context-key';

test.each([
  ['a session key', 'session-a', 'session-a'],
  ['no session key', null, 'task-1:4@1'],
])(
  'it keys the context on a harness that keeps sessions by %s, whatever the turn and its resets',
  (_case, sessionKey, expected) => {
    const spec = { keepsSession: true, sessionKey, runKey: 'task-1:4@1' };

    expect([
      buildContextKey(spec, { turnKey: 'turn-a', resets: 0 }),
      buildContextKey(spec, { turnKey: 'turn-b', resets: 2 }),
    ]).toStrictEqual([expected, expected]);
  },
);

test('it keys the context on a harness that keeps none by the run, the guest turn and the resets', () => {
  const spec = { keepsSession: false, sessionKey: 'session-a', runKey: 'task-1:4@1' };

  expect([
    buildContextKey(spec, { turnKey: 'turn-a', resets: 0 }),
    buildContextKey(spec, { turnKey: 'turn-a', resets: 1 }),
    buildContextKey(spec, { turnKey: 'turn-b', resets: 0 }),
  ]).toStrictEqual(['task-1:4@1:turn-a:0', 'task-1:4@1:turn-a:1', 'task-1:4@1:turn-b:0']);
});
