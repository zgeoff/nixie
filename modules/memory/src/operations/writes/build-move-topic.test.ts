import { expect, test } from 'bun:test';
import type { SubjectID } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { readRecalled } from '../../test-utils/read-recalled.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';
import type { MemoryHostOptions } from '../../test-utils/start-memory-host.ts';

async function setupTest(options: MemoryHostOptions = {}) {
  const ctx = await startMemoryHost({ startMs: 1_000_000, ...options });

  return {
    ...ctx,
    remember: (text: string, topic: string) =>
      readDoneValue(
        ctx.owner.act('memory.remember', { ...ctx.labels, text, topic, subject: 'owner' }),
      ),
    readTopics: async (itemIDs: readonly SubjectID<'memory.item'>[]) => {
      const recalled = await ctx.owner.act('memory.recall', { itemIDs: [...itemIDs] });

      return readRecalled(recalled).items.map((item) => [item.topic, item.subject, item.state]);
    },
  };
}

test('it moves a topic with its sub-topics and retired items, and the thread hears no news of it', async () => {
  const ctx = await setupTest();
  const cafe = await ctx.remember('The cafe opens at eight', 'Places');
  const library = await ctx.remember('The library opens at ten', 'Places/Library');

  await ctx.owner.act('memory.retire', { itemID: library.itemID, version: 1 });

  const before = await readDoneValue(
    ctx.assistant.act('memory.context', {
      threadID: 'thread-1',
      epoch: 'start',
      opens: true,
      text: '',
      given: [],
    }),
  );

  const moved = await ctx.owner.act('memory.move-topic', {
    from: { topic: 'Places', subject: 'owner' },
    to: { topic: 'Town', subject: 'shared' },
  });

  const after = await readDoneValue(
    ctx.assistant.act('memory.context', {
      threadID: 'thread-1',
      epoch: 'start',
      opens: false,
      text: '',
      given: [],
      toldSeq: before.seq,
    }),
  );

  const topics = await ctx.readTopics([cafe.itemID, library.itemID]);

  expect({ moved: readDone(moved), topics, news: after.news }).toStrictEqual({
    moved: { kind: 'moved', active: 1, retired: 1 },
    topics: [
      ['Town', 'shared', 'active'],
      ['Town/Library', 'shared', 'retired'],
    ],
    news: [],
  });
});

test('it gives one notice for a move, whose undo leaves an item that changed since', async () => {
  const ctx = await setupTest();
  const cafe = await ctx.remember('The cafe opens at eight', 'Places');
  const library = await ctx.remember('The library opens at ten', 'Places');

  await readDoneValue(
    ctx.assistant.act('memory.move-topic', {
      from: { topic: 'Places', subject: 'owner' },
      to: { topic: 'Town', subject: 'owner' },
    }),
  );

  await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: cafe.itemID, version: 2, text: 'The cafe is shut' }),
  );

  const listed = await readDoneValue(ctx.owner.act('memory.notices', {}));

  const noticeID = listed.notices[0]?.noticeID ?? '';

  const undone = await ctx.owner.act('memory.undo', { notice: noticeID });
  const topics = await ctx.readTopics([cafe.itemID, library.itemID]);

  expect({ notices: listed.notices, undone: readDone(undone), topics }).toStrictEqual({
    notices: [
      {
        noticeID,
        seq: expect.any(Number),
        atMs: 1_000_000,
        actorID: 'assistant',
        change: 'moved',
        items: 2,
        topics: { from: 'Places', to: 'Town' },
        undo: 'available',
      },
    ],
    undone: { kind: 'moved-back', items: 1, left: 1 },
    topics: [
      ['Town', 'owner', 'active'],
      ['Places', 'owner', 'active'],
    ],
  });
});

test('it leaves an item that joined the topic after the card was made', async () => {
  const ctx = await setupTest({ asksBeforeAssistantChanges: true });
  const cafe = await ctx.remember('The cafe opens at eight', 'Places');

  const held = await ctx.assistant.act('memory.move-topic', {
    from: { topic: 'Places', subject: 'owner' },
    to: { topic: 'Town', subject: 'owner' },
  });

  const later = await ctx.remember('The market is on Fridays', 'Places');

  invariant(held.kind === 'asked', 'the policy asks first');

  await ctx.approve(held.actionID);

  const topics = await ctx.readTopics([cafe.itemID, later.itemID]);

  expect(topics).toStrictEqual([
    ['Town', 'owner', 'active'],
    ['Places', 'owner', 'active'],
  ]);
});
