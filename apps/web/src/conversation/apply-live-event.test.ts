import { expect, test } from 'bun:test';
import { applyLiveEvent, emptyLiveConversation } from './apply-live-event.ts';

test('it adds a message the stream sent after the ones it holds', () => {
  const state = applyLiveEvent(
    emptyLiveConversation,
    {
      kind: 'message',
      message: { messageID: 'msg-1', atMs: 1, from: 'owner', state: 'present', text: 'Hello' },
    },
    null,
  );

  expect(state.messages).toStrictEqual([
    { messageID: 'msg-1', atMs: 1, from: 'owner', state: 'present', text: 'Hello' },
  ]);
});

test('it builds the preview of a turn from its deltas and calls', () => {
  const events = [
    { kind: 'turn-started', turnID: 'turn-1' },
    { kind: 'delta', turnID: 'turn-1', text: 'Let me ' },
    { kind: 'call', turnID: 'turn-1', name: 'notes_write' },
    { kind: 'delta', turnID: 'turn-1', text: 'check.' },
    { kind: 'call-ended', turnID: 'turn-1', name: 'notes_write', outcome: 'held' },
  ] as const;

  const state = events.reduce(
    (current, event) => applyLiveEvent(current, event, null),
    emptyLiveConversation,
  );

  expect(state.turn).toStrictEqual({
    turnID: 'turn-1',
    text: 'Let me check.',
    calls: [{ name: 'notes_write', outcome: 'held' }],
  });
});

test('it starts a preview from a delta when the stream opened in the middle of a turn', () => {
  const state = applyLiveEvent(
    emptyLiveConversation,
    { kind: 'delta', turnID: 'turn-9', text: 'and so' },
    null,
  );

  expect(state.turn).toStrictEqual({ turnID: 'turn-9', text: 'and so', calls: [] });
});

test('it clears the preview text once the reply arrives as a message, and keeps the calls', () => {
  const started = [
    { kind: 'turn-started', turnID: 'turn-1' },
    { kind: 'call', turnID: 'turn-1', name: 'memory_recall' },
    { kind: 'delta', turnID: 'turn-1', text: 'Your fern is a Boston fern.' },
  ] as const;

  const before = started.reduce(
    (current, event) => applyLiveEvent(current, event, null),
    emptyLiveConversation,
  );

  const state = applyLiveEvent(
    before,
    {
      kind: 'message',
      message: {
        messageID: 'msg-2',
        atMs: 2,
        from: 'assistant',
        state: 'present',
        text: 'Your fern is a Boston fern.',
      },
    },
    null,
  );

  expect(state.turn).toStrictEqual({
    turnID: 'turn-1',
    text: '',
    calls: [{ name: 'memory_recall', outcome: null }],
  });
});

test('it ends the turn after the newest message, with the calls it made', () => {
  const before = [
    { kind: 'turn-started', turnID: 'turn-1' },
    { kind: 'call', turnID: 'turn-1', name: 'notes_write' },
    { kind: 'call-ended', turnID: 'turn-1', name: 'notes_write', outcome: 'denied' },
  ] as const;

  const running = before.reduce(
    (current, event) => applyLiveEvent(current, event, null),
    emptyLiveConversation,
  );

  const state = applyLiveEvent(
    running,
    { kind: 'turn-ended', turnID: 'turn-1', outcome: 'failed' },
    'msg-2',
  );

  expect([state.turn, state.endedTurns]).toStrictEqual([
    null,
    [
      {
        turnID: 'turn-1',
        outcome: 'failed',
        calls: [{ name: 'notes_write', outcome: 'denied' }],
        afterMessageID: 'msg-2',
      },
    ],
  ]);
});

test('it ends two calls of the same tool in the order they started', () => {
  const events = [
    { kind: 'call', turnID: 'turn-1', name: 'notes_write' },
    { kind: 'call', turnID: 'turn-1', name: 'notes_write' },
    { kind: 'call-ended', turnID: 'turn-1', name: 'notes_write', outcome: 'done' },
  ] as const;

  const state = events.reduce(
    (current, event) => applyLiveEvent(current, event, null),
    emptyLiveConversation,
  );

  expect(state.turn?.calls).toStrictEqual([
    { name: 'notes_write', outcome: 'done' },
    { name: 'notes_write', outcome: null },
  ]);
});

test('it notes a forget the stream reported', () => {
  const state = applyLiveEvent(
    emptyLiveConversation,
    { kind: 'forgotten', messageID: 'msg-1' },
    null,
  );

  expect(state.forgottenIDs).toStrictEqual(['msg-1']);
});
