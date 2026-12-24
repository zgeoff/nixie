import { expect, test } from 'bun:test';
import { startTapKeysTransport } from '../test-utils/start-tap-keys-transport.ts';

function setupTest() {
  return startTapKeysTransport({ hasTapKeys: true });
}

test('it holds the key for the act with the passkey that tapped, and names the action before it ends', async () => {
  const ctx = setupTest();

  const evidence = await ctx.tapFor('shed.open');

  const answer = await ctx.laptop.client.operations.act({
    operation: 'shed.open',
    input: {},
    tap: { evidence, key: { keyID: 'key-1', key: 'opened-1' } },
  });

  expect({ answer, calls: ctx.tapKeys.calls, acts: ctx.acts.length }).toStrictEqual({
    answer: { kind: 'done', actionID: 'action-open', value: {} },
    calls: [
      { kind: 'read-needs', operation: 'shed.open', input: {} },
      { kind: 'read-needs', operation: 'shed.open', input: {} },
      {
        kind: 'run',
        given: { keyID: 'key-1', key: 'opened-1', passkeyID: 'passkey-1' },
        keyFor: 'this-call',
      },
      { kind: 'noted', actionID: 'action-open' },
      { kind: 'ended', isNewAndDone: true },
    ],
    acts: 1,
  });
});

test('it looks the key up by the input as the operation reads it, for the tap and for the act', async () => {
  const ctx = setupTest();
  const input = { shelf: ' seeds ' };

  const evidence = await ctx.tapFor('shed.open', input);

  await ctx.laptop.client.operations.act({
    operation: 'shed.open',
    input,
    tap: { evidence, key: { keyID: 'key-1', key: 'opened-1' } },
  });

  expect(ctx.tapKeys.calls.slice(0, 2)).toStrictEqual([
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
    tap: { evidence, key: { keyID: 'key-1', key: 'opened-1' } },
  });

  expect(ctx.tapKeys.calls).toContainEqual({
    kind: 'run',
    given: { keyID: 'key-1', key: 'opened-1', passkeyID: 'passkey-1' },
    keyFor: { actionID: 'action-waiting' },
  });
});

test('it answers why the tap failed for a malformed key beside it, and hands the key to nobody', async () => {
  const ctx = setupTest();

  const answer = await ctx.laptop.client.operations.act({
    operation: 'shed.open',
    input: {},
    tap: { evidence: 'challenge-never-asked', key: { keyID: '', key: 'not a key!' } },
  });

  expect({ answer, calls: ctx.tapKeys.calls, acts: ctx.acts }).toStrictEqual({
    answer: { kind: 'tap-refused', why: 'unknown-challenge' },
    calls: [],
    acts: [],
  });
});

test.each([
  ['another key than the act takes', 'shed.open', 'key-2'],
  ['a key where the act takes the copies alone', 'shed.rekey', 'key-1'],
  ['a key where the act takes none', 'shed.sweep', 'key-1'],
])('it refuses %s, holds no key and runs nothing', async (_what, operation, keyID) => {
  const ctx = setupTest();

  const evidence = await ctx.tapFor(operation);

  const answer = await ctx.laptop.client.operations.act({
    operation,
    input: {},
    tap: { evidence, key: { keyID, key: 'opened-1' } },
  });

  expect({ answer, calls: ctx.tapKeys.calls, acts: ctx.acts }).toStrictEqual({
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
    tap: { evidence, key: { keyID: 'key-1', key: 'not a key' } },
  });

  expect({ answer, calls: ctx.tapKeys.calls, acts: ctx.acts }).toStrictEqual({
    answer: { kind: 'tap-refused', why: 'other-purpose' },

    // from the ask for the tap alone
    calls: [{ kind: 'read-needs', operation: 'shed.approve', input: {} }],
    acts: [],
  });
});

test('it refuses a key in a nixie where no key goes with a tap, and runs nothing', async () => {
  const ctx = startTapKeysTransport({ hasTapKeys: false });

  const evidence = await ctx.tapFor('shed.open');

  const answer = await ctx.laptop.client.operations.act({
    operation: 'shed.open',
    input: {},
    tap: { evidence, key: { keyID: 'key-1', key: 'opened-1' } },
  });

  expect({ answer, acts: ctx.acts }).toStrictEqual({
    answer: { kind: 'tap-refused', why: 'wrong-key' },
    acts: [],
  });
});

test('it runs nothing and opens no window for a key that opens nothing', async () => {
  const ctx = setupTest();

  const evidence = await ctx.tapFor('shed.open');

  ctx.tapKeys.refuseKeys();

  const answer = await ctx.laptop.client.operations.act({
    operation: 'shed.open',
    input: {},
    tap: { evidence, key: { keyID: 'key-1', key: 'opened-1' } },
  });

  const window = await ctx.sessions.taps.readWindow(ctx.laptop.sessionID);

  expect({ answer, acts: ctx.acts, window }).toStrictEqual({
    answer: { kind: 'tap-refused', why: 'wrong-key' },
    acts: [],
    window: null,
  });
});

test('it hands on nothing for a tap that brings no key', async () => {
  const ctx = setupTest();

  const evidence = await ctx.tapFor('shed.sweep');

  const answer = await ctx.laptop.client.operations.act({
    operation: 'shed.sweep',
    input: {},
    tap: { evidence },
  });

  expect({ kind: answer.kind, calls: ctx.tapKeys.calls }).toStrictEqual({
    kind: 'done',
    calls: [{ kind: 'read-needs', operation: 'shed.sweep', input: {} }],
  });
});
