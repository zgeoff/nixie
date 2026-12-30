import { expect, test } from 'bun:test';
import { applyTurnPreview, emptyLiveConversation } from './apply-turn-preview.ts';

test('it builds the preview of a turn from its text and tool uses', () => {
  const previews = [
    { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
    {
      kind: 'text-delta',
      threadID: 'conversation',
      turnID: 'turn-1',
      messageID: 'msg-1',
      text: 'Let me ',
    },
    { kind: 'tool-use', threadID: 'conversation', turnID: 'turn-1', name: 'garden_water' },
    {
      kind: 'text-delta',
      threadID: 'conversation',
      turnID: 'turn-1',
      messageID: 'msg-2',
      text: 'check.',
    },
    {
      kind: 'tool-use-ended',
      threadID: 'conversation',
      turnID: 'turn-1',
      name: 'garden_water',
      outcome: 'asked',
    },
  ] as const;

  const state = previews.reduce(
    (current, preview) => applyTurnPreview(current, preview),
    emptyLiveConversation,
  );

  expect(state.replies).toStrictEqual([{ messageID: 'msg-1', text: 'Let me ' }]);

  expect(state.turn).toStrictEqual({
    turnID: 'turn-1',
    messageID: 'msg-2',
    text: 'check.',
    calls: [{ name: 'garden_water', outcome: 'asked' }],
  });
});

test('it starts a preview from its text when the stream opened in the middle of a turn', () => {
  const state = applyTurnPreview(emptyLiveConversation, {
    kind: 'text-delta',
    threadID: 'conversation',
    turnID: 'turn-9',
    text: 'and so',
  });

  expect(state.turn).toStrictEqual({ turnID: 'turn-9', text: 'and so', calls: [] });
});

test('it ends an interrupted turn, and keeps the words of the reply it was writing', () => {
  const previews = [
    { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
    {
      kind: 'text-delta',
      threadID: 'conversation',
      turnID: 'turn-1',
      messageID: 'unfinished',
      text: 'The ferns need',
    },
    { kind: 'turn-ended', threadID: 'conversation', turnID: 'turn-1', outcome: 'interrupted' },
  ] as const;

  const state = previews.reduce(
    (current, preview) => applyTurnPreview(current, preview),
    emptyLiveConversation,
  );

  expect(state).toStrictEqual({
    replies: [],
    turn: null,
    endedTurnIDs: ['turn-1'],
    cutReplies: [{ turnID: 'turn-1', messageID: 'unfinished', text: 'The ferns need' }],
  });
});

test('it ends two uses of the same tool in the order they started', () => {
  const previews = [
    { kind: 'tool-use', threadID: 'conversation', turnID: 'turn-1', name: 'garden_water' },
    { kind: 'tool-use', threadID: 'conversation', turnID: 'turn-1', name: 'garden_water' },
    {
      kind: 'tool-use-ended',
      threadID: 'conversation',
      turnID: 'turn-1',
      name: 'garden_water',
      outcome: 'done',
    },
  ] as const;

  const state = previews.reduce(
    (current, preview) => applyTurnPreview(current, preview),
    emptyLiveConversation,
  );

  expect(state.turn?.calls).toStrictEqual([
    { name: 'garden_water', outcome: 'done' },
    { name: 'garden_water', outcome: null },
  ]);
});

test.each([
  { outcome: 'finished', text: 'Watered.', expected: ['Watered.'] },
  { outcome: 'failed', text: '', expected: [] },
] as const)('it skips a blank tool answer when the turn $outcome', (example) => {
  const turn = { turnID: 'turn-1', threadID: 'conversation' };

  const previews = [
    { kind: 'text-delta', ...turn, messageID: 'msg-1', text: ' \n' },
    { kind: 'tool-use', ...turn, name: 'garden_water' },
    { kind: 'text-delta', ...turn, messageID: 'msg-2', text: example.text },
    { kind: 'turn-ended', ...turn, outcome: example.outcome },
  ] as const;

  const state = previews.reduce(
    (current, preview) => applyTurnPreview(current, preview),
    emptyLiveConversation,
  );

  expect(state.replies.map((reply) => reply.text)).toStrictEqual([...example.expected]);
});

test('it drops failed words before the next attempt streams in the same turn', () => {
  const turn = { turnID: 'turn-1', threadID: 'conversation' };

  const previews = [
    { kind: 'text-delta', ...turn, messageID: 'msg-1', text: 'Discarded. ' },
    { kind: 'turn-started', ...turn },
    { kind: 'retry-wait', threadID: turn.threadID, reason: 'overloaded', nextAtMs: 100 },
    { kind: 'retry-wait-ended', threadID: turn.threadID },
    { kind: 'text-delta', ...turn, messageID: 'msg-2', text: 'Final' },
    { kind: 'turn-ended', ...turn, outcome: 'finished' },
  ] as const;

  const state = previews.reduce(
    (current, preview) => applyTurnPreview(current, preview),
    emptyLiveConversation,
  );

  expect(state.replies.map((reply) => reply.text)).toStrictEqual(['Final']);
});

test('it drops a finished preview from an older producer without an ID', () => {
  const turn = { turnID: 'turn-1', threadID: 'conversation' };

  const writing = applyTurnPreview(emptyLiveConversation, {
    kind: 'text-delta',
    ...turn,
    text: 'Checking.',
  });

  const finished = applyTurnPreview(writing, { kind: 'turn-ended', ...turn, outcome: 'finished' });

  expect(finished.replies).toStrictEqual([]);
});

test.each([
  { kind: 'retry-wait', reason: 'overloaded', nextAtMs: 100, threadID: 'conversation' },
  { kind: 'model-wait', waitsFor: { kind: 'sandbox-host' }, threadID: 'conversation' },
] as const)('it keeps the same reply through $kind without further deltas', (preview) => {
  const turn = { turnID: 'turn', threadID: 'conversation' };
  const reply = { messageID: 'msg-1', text: 'Checking.' };

  const writing = applyTurnPreview(emptyLiveConversation, {
    kind: 'text-delta',
    ...turn,
    ...reply,
  });

  const waiting = applyTurnPreview(writing, preview);

  expect(waiting.turn?.text).toBe(reply.text);
});
