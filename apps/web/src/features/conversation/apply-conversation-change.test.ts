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
    { kind: 'text-delta', threadID: 'conversation', turnID: 'turn-1', text: 'Let me ' },
    { kind: 'tool-use', threadID: 'conversation', turnID: 'turn-1', name: 'garden_water' },
    { kind: 'text-delta', threadID: 'conversation', turnID: 'turn-1', text: 'check.' },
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

  expect(state.replies).toStrictEqual([
    { turnID: 'turn-1', afterCalls: 0, messageID: null, text: 'Let me ' },
  ]);

  expect(state.turn).toStrictEqual({
    turnID: 'turn-1',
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
      text: 'Your fern is a Boston fern.',
    },
  ] as const;

  const before = previews.reduce(
    (current, preview) => applyConversationChange(current, { kind: 'preview', preview }, null),
    emptyLiveConversation,
  );

  const state = applyConversationChange(
    applyConversationChange(before, { kind: 'said', erased: false, messageID: 'msg-2' }, null),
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
    { kind: 'text-delta', threadID: 'conversation', turnID: 'turn-1', text: 'The ferns need' },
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

test.each([{ kind: 'opened' }, { kind: 'forgotten', messageIDs: ['msg-2'] }] as const)(
  'it drops the waiting reply on $kind',
  (change) => {
    const state = applyConversationChange(
      {
        ...emptyLiveConversation,
        replies: [{ turnID: 'turn-1', afterCalls: 0, messageID: 'msg-2', text: 'Checking.' }],
      },
      change,
      null,
    );

    expect(state.replies).toStrictEqual([]);
  },
);

test('it drops the finished preview when the answer saved no message', () => {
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

  const state = applyConversationChange(finished, { kind: 'closed', turnID: turn.turnID }, null);

  expect(state.replies).toStrictEqual([]);
});
