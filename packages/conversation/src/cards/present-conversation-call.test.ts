import { expect, test } from 'bun:test';
import { presentConversationCall } from './present-conversation-call.ts';

function setupTest() {
  const message = {
    messageID: 'm-1',
    atMs: 1,
    author: { kind: 'actor' as const, actorID: 'a-1' },
    state: 'present' as const,
    text: 'Pick up the parcel',
  };

  const readMessages = () => Promise.resolve({ kind: 'done' as const, value: [message] });

  return { readMessages };
}

test('it shows the words a forget would remove', async () => {
  const ctx = setupTest();

  const card = await presentConversationCall(
    'conversation.forget',
    { messageID: 'm-1' },
    ctx.readMessages,
  );

  expect(card).toStrictEqual({
    sentence: 'Forget a message and the records it copied',
    fields: [{ label: 'Message', value: 'Pick up the parcel' }],
    approveLabel: 'Forget',
    drawnFrom: 'present',
  });
});

test('it gives no card for a post the operation would refuse', async () => {
  const ctx = setupTest();

  const card = await presentConversationCall('conversation.post', { text: 7 }, ctx.readMessages);

  expect(card).toBeNull();
});

test.each([
  [
    'a forgotten message',
    [
      {
        messageID: 'm-1',
        atMs: 1,
        author: { kind: 'actor' as const, actorID: 'a-1' },
        state: 'forgotten' as const,
      },
    ],
    false,
  ],
  ['no message', [], false],
] as const)(
  'it marks a forget of %s as one approving would not change',
  async (_label, found, canApprove) => {
    const card = await presentConversationCall('conversation.forget', { messageID: 'm-1' }, () =>
      Promise.resolve({ kind: 'done' as const, value: found }),
    );

    expect(card).toStrictEqual({
      sentence: 'Forget a message and the records it copied',
      fields: [{ label: 'Message', value: 'gone, or already forgotten' }],
      approveLabel: 'Forget',
      drawnFrom: found.length === 0 ? 'gone' : 'forgotten',
      canApprove,
    });
  },
);

test('it leaves approve open when the message could not be read', async () => {
  const card = await presentConversationCall('conversation.forget', { messageID: 'm-1' }, () =>
    Promise.resolve({ kind: 'denied' as const, reason: 'a rule denies reading messages' }),
  );

  expect(card).toStrictEqual({
    sentence: 'Forget a message and the records it copied',
    fields: [{ label: 'Message', value: 'gone, or already forgotten' }],
    approveLabel: 'Forget',
    drawnFrom: 'gone',
  });
});
