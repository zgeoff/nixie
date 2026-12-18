import { expect, test } from 'bun:test';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { startConversationHost } from '../test-utils/start-conversation-host.ts';

function setupTest() {
  return startConversationHost();
}

test('it returns a posted message from read, authored by the actor who posted it', async () => {
  const ctx = await setupTest();

  await ctx.owner().act('conversation.post', { text: 'Morning' });

  const read = await ctx.owner().act('conversation.read', {});

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [{ type: 'threads.message', id: expect.any(String) }],
    value: [
      {
        messageID: expect.any(String),
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'present',
        text: 'Morning',
      },
    ],
  });
});

test.each(['', '   '])('it refuses to post the blank text %p', async (text) => {
  const ctx = await setupTest();
  const posted = await ctx.owner().act('conversation.post', { text });

  expect(posted).toStrictEqual({
    kind: 'invalid',
    issues: [{ code: 'custom', path: ['text'], message: 'set text to the words of the message' }],
  });
});

test('it posts nothing for a key reused with other words, and says so', async () => {
  const ctx = await setupTest();
  const first = await ctx.owner().act('conversation.post', { text: 'Water the beans', key: 'k-1' });
  const reused = await ctx.owner().act('conversation.post', { text: 'Water the peas', key: 'k-1' });
  const read = await ctx.owner().act('conversation.read', {});

  expect({ reused: pickDoneValue(reused), count: pickDoneValue(read).length }).toStrictEqual({
    reused: { messageID: pickDoneValue(first).messageID, repeat: 'other-text' },
    count: 1,
  });
});

test('it answers a repeated key with the same words with the first message, and posts nothing', async () => {
  const ctx = await setupTest();

  const first = await ctx.owner().act('conversation.post', {
    text: 'Seeds arrive Monday',
    key: 'k-2',
  });

  const retry = await ctx.owner().act('conversation.post', {
    text: 'Seeds arrive Monday',
    key: 'k-2',
  });

  const read = await ctx.owner().act('conversation.read', {});

  expect({ retry: pickDoneValue(retry), count: pickDoneValue(read).length }).toStrictEqual({
    retry: { messageID: pickDoneValue(first).messageID, repeat: 'same-text' },
    count: 1,
  });
});

test('it gives each actor its own message when two actors post with the same key', async () => {
  const ctx = await setupTest();
  const mine = await ctx.owner().act('conversation.post', { text: 'Water the beans', key: 'k-3' });

  const theirs = await ctx
    .helper()
    .act('conversation.post', { text: 'Water the beans', key: 'k-3' });

  const read = await ctx.owner().act('conversation.read', {});

  const theirsValue = pickDoneValue(theirs);
  const anotherID: unknown = expect.not.stringMatching(pickDoneValue(mine).messageID);

  expect({ theirsValue, messages: pickDoneValue(read) }).toStrictEqual<unknown>({
    theirsValue: { messageID: anotherID },
    messages: [
      {
        messageID: pickDoneValue(mine).messageID,
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'present',
        text: 'Water the beans',
      },
      {
        messageID: theirsValue.messageID,
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'helper' },
        state: 'present',
        text: 'Water the beans',
      },
    ],
  });
});

test('it posts a keyed message once across a restart, and answers the repeat with the first message', async () => {
  const ctx = await setupTest();

  const first = await ctx.owner().act('conversation.post', {
    text: 'Seeds arrive Monday',
    key: 'k-5',
  });

  await ctx.restart();

  const owner = ctx.owner();

  const retry = await owner.act('conversation.post', { text: 'Seeds arrive Monday', key: 'k-5' });
  const read = await owner.act('conversation.read', {});

  const firstID = pickDoneValue(first).messageID;

  expect({ retry: pickDoneValue(retry), messages: pickDoneValue(read) }).toStrictEqual({
    retry: { messageID: firstID, repeat: 'same-text' },
    messages: [
      {
        messageID: firstID,
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'present',
        text: 'Seeds arrive Monday',
      },
    ],
  });
});

test('#describe shows the words a post would add, on a choice labelled Post', async () => {
  const ctx = await setupTest();
  const description = await ctx.describe('conversation.post', 'Water the beans');

  expect(description).toStrictEqual({
    sentence: 'Post a message in the conversation',
    fields: [{ label: 'Message', value: 'Water the beans' }],
    approveLabel: 'Post',
  });
});

test('it answers the repeat of a forgotten keyed message with the first message, and posts nothing', async () => {
  const ctx = await setupTest();
  const first = await ctx.owner().act('conversation.post', { text: 'Gate code 2291', key: 'k-9' });

  const firstID = pickDoneValue(first).messageID;

  await ctx.owner().act('conversation.forget', { messageID: firstID });

  const retry = await ctx.owner().act('conversation.post', { text: 'Gate code 2291', key: 'k-9' });
  const read = await ctx.owner().act('conversation.read', {});

  expect({ retry: pickDoneValue(retry), messages: pickDoneValue(read) }).toStrictEqual({
    retry: { messageID: firstID, repeat: 'same-text' },
    messages: [
      {
        messageID: firstID,
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'forgotten',
      },
    ],
  });
});

test.each([
  ['the zone of the device it came from', 'Asia/Tokyo', 'Fri 15 Jan 2027, 17:00, Tokyo'],
  [
    'the owner zone when the device names one nobody knows',
    'Mars/Base',
    'Fri 15 Jan 2027, 19:00, Sydney',
  ],
])('it tells the model the time in %s, and the name of the device', async (_name, zone, sent) => {
  const ctx = await setupTest();

  ctx.script({ text: 'Morning.' });

  // The year shows because the turn runs in a later one.
  await ctx.owner().act('conversation.post', { text: 'Morning', zone });

  ctx.clock.advance(400 * 24 * 60 * 60 * 1000);

  await ctx.runTurn();

  expect(ctx.requests[0]?.messages).toStrictEqual([
    {
      role: 'user',
      text: expect.stringContaining(`from="Robin" sent="${sent}" session="Kitchen tablet"`),
    },
  ]);
});
