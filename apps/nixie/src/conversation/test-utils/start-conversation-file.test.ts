import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startConversationFile } from './start-conversation-file.ts';

function setupTest() {
  return startConversationFile();
}

test('it keeps live message text out of every data file while read still returns it', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'sentinel-quartz-lantern-7710' });

  const read = await ctx.owner.act('conversation.read', {});

  const files = ctx.readDataFiles();

  expect({
    read,
    names: files.map((entry) => entry.name),
    holdingText: files
      .filter((entry) => entry.bytes.includes('sentinel-quartz-lantern-7710'))
      .map((entry) => entry.name),
  }).toStrictEqual({
    read: {
      kind: 'done',
      actionID: expect.any(String),
      sources: expect.any(Array),
      value: [
        {
          messageID: expect.any(String),
          atMs: 1_800_000_000_000,
          author: { kind: 'actor', actorID: ctx.ownerID },
          state: 'present',
          text: 'sentinel-quartz-lantern-7710',
        },
      ],
    },
    names: expect.arrayContaining(['data.db', 'data.db-wal']),
    holdingText: [],
  });
});

test('it leaves no trace of forgotten text in the data files after stop', async () => {
  const ctx = await setupTest();
  const posted = await ctx.owner.act('conversation.post', { text: 'sentinel-copper-teapot-5821' });

  invariant(posted.kind === 'done', `the post did not run: ${JSON.stringify(posted)}`);

  await ctx.owner.act('conversation.forget', { messageID: posted.value.messageID });
  await ctx.stop();

  const files = ctx.readDataFiles();

  expect({
    names: files.map((entry) => entry.name),
    holdingText: files
      .filter((entry) => entry.bytes.includes('sentinel-copper-teapot-5821'))
      .map((entry) => entry.name),
    holdingKind: files.some((entry) => entry.bytes.includes('threads.delivered')),
  }).toStrictEqual({
    names: expect.arrayContaining(['data.db']),
    holdingText: [],
    holdingKind: true,
  });
});
