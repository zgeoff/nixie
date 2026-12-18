import { expect, test } from 'bun:test';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { readLogEvents } from '../test-utils/read-log-events.ts';
import { startConversationHost } from '../test-utils/start-conversation-host.ts';

function setupTest() {
  return startConversationHost();
}

test('it returns messages a page at a time, in order', async () => {
  const ctx = await setupTest();

  await ctx.owner().act('conversation.post', { text: 'One' });
  await ctx.owner().act('conversation.post', { text: 'Two' });
  await ctx.owner().act('conversation.post', { text: 'Three' });

  const firstRead = await ctx.owner().act('conversation.read', { limit: 2 });

  const first = pickDoneValue(firstRead);
  const lastID = first.at(-1)?.messageID ?? 'none';

  const nextRead = await ctx.owner().act('conversation.read', { afterMessageID: lastID, limit: 2 });

  const at = {
    atMs: 1_800_000_000_000,
    author: { kind: 'actor', actorID: 'owner' },
    state: 'present',
  } as const;

  expect({ first, next: pickDoneValue(nextRead) }).toStrictEqual({
    first: [
      { messageID: expect.any(String), ...at, text: 'One' },
      { messageID: expect.any(String), ...at, text: 'Two' },
    ],
    next: [{ messageID: expect.any(String), ...at, text: 'Three' }],
  });
});

test.each([
  { limit: 0, code: 'too_small' },
  { limit: 501, code: 'too_big' },
  { limit: 1.5, code: 'invalid_type' },
])('it refuses a page limit of $limit', async (testCase) => {
  const ctx = await setupTest();
  const read = await ctx.owner().act('conversation.read', { limit: testCase.limit });

  expect(read).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        code: testCase.code,
        path: ['limit'],
        message: 'set limit to a whole number from 1 to 500',
      },
    ],
  });
});

test('it reads the newest page, then the page before it, each oldest first', async () => {
  const ctx = await setupTest();

  for (const text of ['One', 'Two', 'Three', 'Four', 'Five']) {
    await ctx.owner().act('conversation.post', { text });
  }

  const newestRead = await ctx.owner().act('conversation.read', { newest: true, limit: 2 });

  const newest = pickDoneValue(newestRead);
  const firstID = newest[0]?.messageID ?? 'none';

  const earlierRead = await ctx.owner().act('conversation.read', {
    beforeMessageID: firstID,
    limit: 2,
  });

  const at = {
    atMs: 1_800_000_000_000,
    author: { kind: 'actor', actorID: 'owner' },
    state: 'present',
  } as const;

  expect({ newest, earlier: pickDoneValue(earlierRead) }).toStrictEqual({
    newest: [
      { messageID: expect.any(String), ...at, text: 'Four' },
      { messageID: expect.any(String), ...at, text: 'Five' },
    ],
    earlier: [
      { messageID: expect.any(String), ...at, text: 'Two' },
      { messageID: expect.any(String), ...at, text: 'Three' },
    ],
  });
});

test('it refuses a read that names two cursors', async () => {
  const ctx = await setupTest();
  const read = await ctx.owner().act('conversation.read', { newest: true, beforeMessageID: 'x' });

  expect(read).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: [],
        message: 'send at most one of afterMessageID, beforeMessageID, newest and messageID',
      },
    ],
  });
});

test('it reads one message by ID, and nothing for an ID no message has', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner().act('conversation.post', { text: 'Bins out tonight' });

  const postedID = pickDoneValue(posted).messageID;

  const found = await ctx.owner().act('conversation.read', { messageID: postedID });
  const missing = await ctx.owner().act('conversation.read', { messageID: 'no-such-message' });

  expect({ found: pickDoneValue(found), missing: pickDoneValue(missing) }).toStrictEqual({
    found: [
      {
        messageID: postedID,
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'owner' },
        state: 'present',
        text: 'Bins out tonight',
      },
    ],
    missing: [],
  });
});

test('it reports a message whose sealed text is damaged, and keeps the messages around it', async () => {
  const ctx = await setupTest();

  await ctx.owner().act('conversation.post', { text: 'Morning' });
  await ctx.owner().act('conversation.post', { text: 'Lunch at one' });

  const events = await readLogEvents(ctx.store);

  const posted = events.find((event) => event.kind === 'threads.delivered');

  await seedDamagedPayload(ctx.store, posted?.eventID ?? 'missing');

  const read = await ctx.owner().act('conversation.read', {});

  expect(pickDoneValue(read)).toStrictEqual([
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'actor', actorID: 'owner' },
      state: 'damaged',
      detail: expect.any(String),
    },
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'actor', actorID: 'owner' },
      state: 'present',
      text: 'Lunch at one',
    },
  ]);
});

test("it shows a feature's message in its own words, a file only the user sees, and the assistant's reply", async () => {
  const ctx = await setupTest();

  const chart = { file: 'file-4', name: 'beds.png', bytes: 80, mediaType: 'image/png' };

  ctx.script({ text: 'Water it tonight.' });

  await ctx.owner().act('conversation.post', { text: 'How is bed 3?' });
  await ctx.owner().act('garden.send', { noteID: 'n-1' });
  await ctx.owner().act('garden.send', { noteID: 'n-2', chart });
  await ctx.runTurn();

  const read = await ctx.owner().act('conversation.read', {});

  expect(pickDoneValue(read).slice(1)).toStrictEqual([
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'garden' },
      state: 'present',
      text: 'Bed 3 is at 12%.',
    },
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'garden' },
      state: 'present',
      text: 'Soil by bed',
      file: chart,
    },
    {
      messageID: expect.any(String),
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'assistant' },
      state: 'present',
      text: 'Water it tonight.',
    },
  ]);
});
