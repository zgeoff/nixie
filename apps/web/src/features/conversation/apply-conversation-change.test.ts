import { expect, test } from 'bun:test';
import { applyConversationChange, emptyLiveConversation } from './apply-conversation-change.ts';
import { buildMockMessage } from './test-utils/build-mock-message.ts';

test('it adds the messages a catch-up read after the ones it holds', () => {
  const state = applyConversationChange(
    emptyLiveConversation,
    { kind: 'read', messages: [buildMockMessage()] },
    null,
  );

  expect(state.messages).toStrictEqual([buildMockMessage()]);
});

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
    (current, preview) => applyConversationChange(current, { kind: 'preview', preview }, null),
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
  const state = applyConversationChange(
    emptyLiveConversation,
    {
      kind: 'preview',
      preview: { kind: 'text-delta', threadID: 'conversation', turnID: 'turn-9', text: 'and so' },
    },
    null,
  );

  expect(state.turn).toStrictEqual({ turnID: 'turn-9', text: 'and so', calls: [] });
});

test('it clears the preview text once a reply arrives as a message, and keeps the tool uses', () => {
  const previews = [
    { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
    { kind: 'tool-use', threadID: 'conversation', turnID: 'turn-1', name: 'garden_recall' },
    {
      kind: 'text-delta',
      threadID: 'conversation',
      turnID: 'turn-1',
      messageID: 'msg-2',
      text: 'Your fern is a Boston fern.',
    },
  ] as const;

  const before = previews.reduce(
    (current, preview) => applyConversationChange(current, { kind: 'preview', preview }, null),
    emptyLiveConversation,
  );

  const state = applyConversationChange(
    before,
    {
      kind: 'read',
      messages: [
        buildMockMessage({
          messageID: 'msg-2',
          author: { kind: 'actor', actorID: 'actor-assistant' },
          text: 'Your fern is a Boston fern.',
        }),
      ],
    },
    null,
  );

  expect(state.turn).toStrictEqual({
    turnID: 'turn-1',
    text: '',
    calls: [{ name: 'garden_recall', outcome: null }],
  });
});

test("it keeps the preview text when only the owner's own message arrives", () => {
  const before = applyConversationChange(
    emptyLiveConversation,
    {
      kind: 'preview',
      preview: { kind: 'text-delta', threadID: 'conversation', turnID: 'turn-1', text: 'Hm' },
    },
    null,
  );

  const state = applyConversationChange(
    before,
    { kind: 'read', messages: [buildMockMessage()] },
    null,
  );

  expect(state.turn).toStrictEqual({ turnID: 'turn-1', text: 'Hm', calls: [] });
});

test('it ends the turn after the newest message, with the words of the reply it was writing', () => {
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
    (current, preview) => applyConversationChange(current, { kind: 'preview', preview }, 'msg-2'),
    emptyLiveConversation,
  );

  expect([state.turn, state.endedTurns]).toStrictEqual([
    null,
    [
      {
        turnID: 'turn-1',
        outcome: 'interrupted',
        messageID: 'unfinished',
        text: 'The ferns need',
        afterMessageID: 'msg-2',
      },
    ],
  ]);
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
    (current, preview) => applyConversationChange(current, { kind: 'preview', preview }, null),
    emptyLiveConversation,
  );

  expect(state.turn?.calls).toStrictEqual([
    { name: 'garden_water', outcome: 'done' },
    { name: 'garden_water', outcome: null },
  ]);
});

test('it notes each message nixie reports forgotten once', () => {
  const state = applyConversationChange(
    applyConversationChange(
      emptyLiveConversation,
      { kind: 'forgotten', messageIDs: ['msg-1'] },
      null,
    ),
    { kind: 'forgotten', messageIDs: ['msg-1', 'msg-3'] },
    null,
  );

  expect(state.forgottenIDs).toStrictEqual(['msg-1', 'msg-3']);
});

test('it keeps a saved reply across reconnect until the read or a forget removes it', () => {
  const reply = { messageID: 'msg-2', text: 'Checking.' };

  const reopened = applyConversationChange(
    { ...emptyLiveConversation, replies: [reply] },
    { kind: 'opened' },
    null,
  );

  expect(reopened.replies).toStrictEqual([reply]);

  const forgotten = applyConversationChange(
    reopened,
    { kind: 'forgotten', messageIDs: ['msg-2'] },
    null,
  );

  expect(forgotten.replies).toStrictEqual([]);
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
    (current, preview) => applyConversationChange(current, { kind: 'preview', preview }, null),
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
    (current, preview) => applyConversationChange(current, { kind: 'preview', preview }, null),
    emptyLiveConversation,
  );

  expect(state.replies.map((reply) => reply.text)).toStrictEqual(['Final']);
});

test('it drops a finished preview from an older producer without an ID', () => {
  const turn = { turnID: 'turn-1', threadID: 'conversation' };

  const writing = applyConversationChange(
    emptyLiveConversation,
    { kind: 'preview', preview: { kind: 'text-delta', ...turn, text: 'Checking.' } },
    null,
  );

  const finished = applyConversationChange(
    writing,
    { kind: 'preview', preview: { kind: 'turn-ended', ...turn, outcome: 'finished' } },
    null,
  );

  expect(finished.replies).toStrictEqual([]);
});

test('it ignores an erased save replayed after a newer reply starts', () => {
  const writing = applyConversationChange(
    emptyLiveConversation,
    {
      kind: 'preview',
      preview: {
        kind: 'text-delta',
        threadID: 'conversation',
        turnID: 'new',
        messageID: 'new-reply',
        text: 'New',
      },
    },
    null,
  );

  const state = applyConversationChange(
    writing,
    { kind: 'said', messageID: 'old-reply', erased: true },
    null,
  );

  expect(state.turn).toStrictEqual({
    turnID: 'new',
    messageID: 'new-reply',
    text: 'New',
    calls: [],
  });
});

test('it drops forgotten words even when the save event has not arrived', () => {
  const turn = { threadID: 'conversation', turnID: 'turn-1' };

  const writing = applyConversationChange(
    emptyLiveConversation,
    {
      kind: 'preview',
      preview: { kind: 'text-delta', ...turn, messageID: 'msg-1', text: 'Erased' },
    },
    null,
  );

  const finished = applyConversationChange(
    writing,
    { kind: 'preview', preview: { kind: 'turn-ended', ...turn, outcome: 'finished' } },
    null,
  );

  const state = applyConversationChange(
    finished,
    { kind: 'forgotten', messageIDs: ['msg-1'] },
    null,
  );

  expect(state.replies).toStrictEqual([]);
});

test('it removes interrupted tool text when the saved message arrives or is forgotten first', () => {
  const turn = { turnID: 'turn', threadID: 'conversation' };

  const writing = applyConversationChange(
    emptyLiveConversation,
    {
      kind: 'preview',
      preview: { kind: 'text-delta', ...turn, messageID: 'msg-1', text: 'Checking.' },
    },
    null,
  );

  const interrupted = applyConversationChange(
    writing,
    { kind: 'preview', preview: { kind: 'turn-ended', ...turn, outcome: 'interrupted' } },
    null,
  );

  const read = applyConversationChange(
    interrupted,
    { kind: 'read', messages: [buildMockMessage({ text: 'Checking.' })] },
    null,
  );

  const forget = { kind: 'forgotten', messageIDs: ['msg-1'] } as const;

  expect(interrupted.endedTurns[0]?.text).toBe('Checking.');
  expect(read.endedTurns[0]?.text).toBe('');
  expect(applyConversationChange(read, forget, null).endedTurns[0]?.text).toBe('');
  expect(applyConversationChange(interrupted, forget, null).endedTurns[0]?.text).toBe('');
});

test.each([
  { kind: 'retry-wait', reason: 'overloaded', nextAtMs: 100, threadID: 'conversation' },
  { kind: 'model-wait', waitsFor: { kind: 'sandbox-host' }, threadID: 'conversation' },
] as const)('it keeps the same reply through $kind without further deltas', (preview) => {
  const turn = { turnID: 'turn', threadID: 'conversation' };
  const reply = { messageID: 'msg-1', text: 'Checking.' };

  const writing = applyConversationChange(
    emptyLiveConversation,
    { kind: 'preview', preview: { kind: 'text-delta', ...turn, ...reply } },
    null,
  );

  const waiting = applyConversationChange(writing, { kind: 'preview', preview }, null);

  const saved = applyConversationChange(
    waiting,
    { kind: 'said', messageID: reply.messageID, erased: false },
    null,
  );

  expect(waiting.turn?.text).toBe(reply.text);
  expect(saved.replies).toStrictEqual([reply]);
});

test('it leaves legacy text alone on replay and clears it on an assistant read', () => {
  const writing = applyConversationChange(
    emptyLiveConversation,
    {
      kind: 'preview',
      preview: { kind: 'text-delta', threadID: 'conversation', turnID: 'turn', text: 'New' },
    },
    null,
  );

  const replay = applyConversationChange(
    writing,
    { kind: 'said', messageID: 'old', erased: false },
    null,
  );

  const read = applyConversationChange(
    writing,
    {
      kind: 'read',
      messages: [
        {
          author: { kind: 'sender', sender: 'assistant' },
          messageID: 'new',
          state: 'present',
          atMs: 1,
          text: 'New',
        },
      ],
    },
    null,
  );

  expect(replay.turn?.text).toBe('New');
  expect(read.turn?.text).toBe('');
});

test('it releases only unconfirmed words after the reconnect read', () => {
  const reply = { messageID: 'msg-1', text: 'Checking.' };

  const writing = applyConversationChange(
    emptyLiveConversation,
    {
      kind: 'preview',
      preview: { kind: 'text-delta', threadID: 'conversation', turnID: 'turn', ...reply },
    },
    null,
  );

  const opened = applyConversationChange(writing, { kind: 'opened' }, null);
  const stale = applyConversationChange(opened, { kind: 'read', messages: [] }, null);

  const confirmed = applyConversationChange(
    stale,
    { kind: 'said', messageID: reply.messageID, erased: false },
    null,
  );

  const caughtUp = { kind: 'read', messages: [], reopened: true } as const;

  expect(stale.replies[0]?.text).toBe(reply.text);
  expect(applyConversationChange(stale, caughtUp, null).replies).toStrictEqual([]);
  expect(applyConversationChange(confirmed, caughtUp, null).replies).toStrictEqual([reply]);
});
