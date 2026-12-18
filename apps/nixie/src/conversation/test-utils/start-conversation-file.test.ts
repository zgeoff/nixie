import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startConversationFile } from './start-conversation-file.ts';

function setupTest() {
  return startConversationFile();
}

test('it keeps live message text out of every data file while read still returns it', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.post', { text: 'sentinel-quartz-lantern-7710' });
  await ctx.deliver('garden-bot', { key: 'probe/7', text: 'sentinel-maple-kettle-3048' });

  const read = await ctx.owner.act('conversation.read', {});

  const files = ctx.readDataFiles();

  expect({
    read,
    names: files.map((entry) => entry.name),
    holdingText: files
      .filter((entry) => /sentinel-(?:quartz-lantern-7710|maple-kettle-3048)/u.test(entry.bytes))
      .map((entry) => entry.name),
    holdingSender: files.some((entry) => entry.bytes.includes('garden-bot')),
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
        {
          messageID: expect.any(String),
          atMs: 1_800_000_000_000,
          author: { kind: 'sender', sender: 'garden-bot' },
          state: 'present',
          text: 'sentinel-maple-kettle-3048',
        },
      ],
    },
    names: expect.arrayContaining(['data.db', 'data.db-wal']),
    holdingText: [],
    holdingSender: true,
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
    holdingKind: files.some((entry) => entry.bytes.includes('conversation.posted')),
  }).toStrictEqual({
    names: expect.arrayContaining(['data.db']),
    holdingText: [],
    holdingKind: true,
  });
});

test('it keeps the name of a delivered file out of every data file', async () => {
  const ctx = await setupTest();

  await ctx.deliver('pantry-scanner', {
    key: 'chart/4',
    text: 'Seed tally',
    file: {
      file: 'file-4',
      name: 'sentinel-hazel-ledger-1193.csv',
      bytes: 80,
      mediaType: 'text/csv',
    },
  });

  const files = ctx.readDataFiles();

  expect({
    holdingName: files
      .filter((entry) => entry.bytes.includes('sentinel-hazel-ledger-1193'))
      .map((entry) => entry.name),
    holdingSender: files.some((entry) => entry.bytes.includes('pantry-scanner')),
  }).toStrictEqual({ holdingName: [], holdingSender: true });
});
