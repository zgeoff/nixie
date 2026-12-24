import { expect, test } from 'bun:test';
import { startLocksTransport } from '../test-utils/start-locks-transport.ts';

function setupTest() {
  return startLocksTransport({ hasLocks: true });
}

test('it holds the key for the act with the passkey that tapped, and names the action before it ends', async () => {
  const ctx = setupTest();

  const evidence = await ctx.tapFor('shed.open');

  const answer = await ctx.laptop.client.operations.act({
    operation: 'shed.open',
    input: {},
    tap: { evidence, key: { lockID: 'lock-1', key: 'key-1' } },
  });

  expect({ answer, calls: ctx.locks.calls, acts: ctx.acts.length }).toStrictEqual({
    answer: { kind: 'done', actionID: 'action-open', value: {} },
    calls: [
      { kind: 'read-needs', operation: 'shed.open', input: {} },
      { kind: 'read-needs', operation: 'shed.open', input: {} },
      {
        kind: 'run',
        given: { lockID: 'lock-1', key: 'key-1', passkeyID: 'passkey-1' },
        keyFor: 'this-call',
      },
      { kind: 'noted', actionID: 'action-open' },
      { kind: 'ended', isNewAndDone: true },
    ],
    acts: 1,
  });
});

test('it looks the lock up by the input as the operation reads it, for the tap and for the act', async () => {
  const ctx = setupTest();
  const input = { shelf: ' seeds ' };

  const evidence = await ctx.tapFor('shed.open', input);

  await ctx.laptop.client.operations.act({
    operation: 'shed.open',
    input,
    tap: { evidence, key: { lockID: 'lock-1', key: 'key-1' } },
  });

  expect(ctx.locks.calls.slice(0, 2)).toStrictEqual([
    { kind: 'read-needs', operation: 'shed.open', input: { shelf: 'seeds' } },
    { kind: 'read-needs', operation: 'shed.open', input: { shelf: 'seeds' } },
  ]);
});

test('it holds the key of an approval for the action that waits on the card', async () => {
  const ctx = setupTest();

  const evidence = await ctx.tapFor('shed.approve');

  await ctx.laptop.client.operations.act({
    operation: 'shed.approve',
    input: {},
    tap: { evidence, key: { lockID: 'lock-1', key: 'key-1' } },
  });

  expect(ctx.locks.calls).toContainEqual({
    kind: 'run',
    given: { lockID: 'lock-1', key: 'key-1', passkeyID: 'passkey-1' },
    keyFor: { actionID: 'action-waiting' },
  });
});

test('it answers why the tap failed for a malformed key beside it, and never asks the locks', async () => {
  const ctx = setupTest();

  const answer = await ctx.laptop.client.operations.act({
    operation: 'shed.open',
    input: {},
    tap: { evidence: 'challenge-never-asked', key: { lockID: '', key: 'not a key!' } },
  });

  expect({ answer, calls: ctx.locks.calls, acts: ctx.acts }).toStrictEqual({
    answer: { kind: 'tap-refused', why: 'unknown-challenge' },
    calls: [],
    acts: [],
  });
});

test.each([
  ['a key for another lock', 'shed.open', 'lock-2'],
  ['a key where the act changes the lock and opens nothing', 'shed.rekey', 'lock-1'],
  ['a key where the act has to do with no lock', 'shed.sweep', 'lock-1'],
])('it refuses %s, holds no key and runs nothing', async (_what, operation, lockID) => {
  const ctx = setupTest();

  const evidence = await ctx.tapFor(operation);

  const answer = await ctx.laptop.client.operations.act({
    operation,
    input: {},
    tap: { evidence, key: { lockID, key: 'key-1' } },
  });

  expect({ answer, calls: ctx.locks.calls, acts: ctx.acts }).toStrictEqual({
    answer: { kind: 'tap-refused', why: 'wrong-key' },
    calls: [
      { kind: 'read-needs', operation, input: {} },
      { kind: 'read-needs', operation, input: {} },
    ],
    acts: [],
  });
});

test('#reveal checks the binding of the tap before the form of the key, and refuses text that is no entry key under a tap for another call as a failed tap', async () => {
  const ctx = setupTest();

  const evidence = await ctx.tapFor('shed.approve');

  const answer = await ctx.laptop.client.operations.act({
    operation: 'shed.open',
    input: {},
    tap: { evidence, key: { lockID: 'lock-1', key: 'not a key' } },
  });

  expect({ answer, calls: ctx.locks.calls, acts: ctx.acts }).toStrictEqual({
    answer: { kind: 'tap-refused', why: 'other-purpose' },

    // from the ask for the tap alone
    calls: [{ kind: 'read-needs', operation: 'shed.approve', input: {} }],
    acts: [],
  });
});

test('it refuses a key in a nixie where nothing can be locked, and runs nothing', async () => {
  const ctx = startLocksTransport({ hasLocks: false });

  const evidence = await ctx.tapFor('shed.open');

  const answer = await ctx.laptop.client.operations.act({
    operation: 'shed.open',
    input: {},
    tap: { evidence, key: { lockID: 'lock-1', key: 'key-1' } },
  });

  expect({ answer, acts: ctx.acts }).toStrictEqual({
    answer: { kind: 'tap-refused', why: 'wrong-key' },
    acts: [],
  });
});

test('it runs nothing and opens no window for a key that does not open its lock', async () => {
  const ctx = setupTest();

  const evidence = await ctx.tapFor('shed.open');

  ctx.locks.refuseKeys();

  const answer = await ctx.laptop.client.operations.act({
    operation: 'shed.open',
    input: {},
    tap: { evidence, key: { lockID: 'lock-1', key: 'key-1' } },
  });

  const window = await ctx.sessions.taps.readWindow(ctx.laptop.sessionID);

  expect({ answer, acts: ctx.acts, window }).toStrictEqual({
    answer: { kind: 'tap-refused', why: 'wrong-key' },
    acts: [],
    window: null,
  });
});

test('it asks the locks nothing for a tap that brings no key', async () => {
  const ctx = setupTest();

  const evidence = await ctx.tapFor('shed.sweep');

  const answer = await ctx.laptop.client.operations.act({
    operation: 'shed.sweep',
    input: {},
    tap: { evidence },
  });

  expect({ kind: answer.kind, calls: ctx.locks.calls }).toStrictEqual({
    kind: 'done',
    calls: [{ kind: 'read-needs', operation: 'shed.sweep', input: {} }],
  });
});
