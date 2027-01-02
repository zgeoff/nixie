import { expect, test } from 'bun:test';
import type { SubjectID } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { readAskedID, readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { readRecalled } from '../../test-utils/read-recalled.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';
import type { MemoryHostOptions } from '../../test-utils/start-memory-host.ts';

async function setupTest(options: MemoryHostOptions = {}) {
  const ctx = await startMemoryHost({ startMs: 1_000_000, ...options });

  return {
    ...ctx,
    remember: (text: string, topic: string) =>
      readDoneValue(
        ctx.assistant.act('memory.remember', { ...ctx.labels, text, topic, subject: 'owner' }),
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
    ctx.assistant.act('memory.context', { threadID: 'thread-1', opens: true, text: '', given: [] }),
  );

  const moved = await ctx.owner.act('memory.move-topic', {
    from: { topic: 'Places', subject: 'owner' },
    to: { topic: 'Town', subject: 'shared' },
  });

  const after = await readDoneValue(
    ctx.assistant.act('memory.context', {
      threadID: 'thread-1',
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

test('it gives one notice for a move, which has no undo', async () => {
  const ctx = await setupTest();
  const cafe = await ctx.remember('The cafe opens at eight', 'Places');
  const library = await ctx.remember('The library opens at ten', 'Places');

  await readDoneValue(
    ctx.assistant.act('memory.move-topic', {
      from: { topic: 'Places', subject: 'owner' },
      to: { topic: 'Town', subject: 'owner' },
    }),
  );

  const listed = await readDoneValue(ctx.owner.act('memory.notices', {}));

  const noticeID = listed.notices[0]?.noticeID ?? '';

  const undone = await ctx.owner.act('memory.undo', { notice: noticeID });
  const topics = await ctx.readTopics([cafe.itemID, library.itemID]);

  const moves = listed.notices.filter((notice) => notice.change === 'moved');

  expect({ notices: moves, undone, topics }).toStrictEqual({
    notices: [
      {
        noticeID,
        seq: expect.any(Number),
        atMs: 1_000_000,
        actorID: 'assistant',
        threadID: null,
        change: 'moved',
        items: 2,
        topics: { from: 'Places', to: 'Town' },
      },
    ],
    undone: expect.objectContaining({
      kind: 'refused',
      refusal: { kind: 'not-found', message: 'No notice that can be undone has that ID.' },
    }),
    topics: [
      ['Town', 'owner', 'active'],
      ['Town', 'owner', 'active'],
    ],
  });
});

test('it leaves an item that joined the topic after the card was made', async () => {
  const ctx = await setupTest({ asksBeforeAssistantChanges: true });

  const remember = async (text: string) => {
    const asked = await ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text,
      topic: 'Places',
      subject: 'owner',
    });

    await ctx.approve(readAskedID(asked));
  };

  await remember('The cafe opens at eight');

  const held = await ctx.assistant.act('memory.move-topic', {
    from: { topic: 'Places', subject: 'owner' },
    to: { topic: 'Town', subject: 'owner' },
  });

  await remember('The market is on Fridays');

  invariant(held.kind === 'asked', 'the policy asks first');

  await ctx.approve(held.actionID);

  const recalled = await ctx.owner.act('memory.recall', {});

  const facts = readRecalled(recalled);

  const topics = Object.fromEntries(
    facts.items.map((item) => [item.text, [item.topic, item.state]]),
  );

  expect(topics).toStrictEqual({
    'The cafe opens at eight': ['Town', 'active'],
    'The market is on Fridays': ['Places', 'active'],
  });
});
