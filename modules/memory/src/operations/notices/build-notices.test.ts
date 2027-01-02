import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { readAskedID, readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

function setupTest() {
  return startMemoryHost({ startMs: 1_000_000 });
}

test('it gives one notice, with the text and the cited source, for an item the assistant writes, and none for the owner', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Cycles to work',
      subject: 'owner',
      sourceIDs: [letter],
    }),
  );

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Allergic to hazelnuts',
    subject: 'owner',
  });

  const listed = await ctx.owner.act('memory.notices', {});

  expect(readDone(listed)).toStrictEqual({
    kind: 'notices',
    notices: [
      {
        noticeID: expect.any(String),
        actionID: expect.any(String),
        seq: expect.toBePositive(),
        atMs: 1_000_000,
        actorID: 'assistant',
        threadID: null,
        itemID: written.itemID,
        shortID: written.shortID,
        change: 'remembered',
        version: 1,
        text: 'Cycles to work',
        untilMs: null,
        sources: [{ source: letter, isForgotten: false, words: 'the letters.letter' }],
        state: 'active',
        agentID: 'assistant',
        isSystem: false,
        undo: 'available',
      },
    ],
  });
});

test('it gives a notice for each kind of change the assistant makes, newest first', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'Likes rain',
      subject: 'owner',
    }),
  );

  await ctx.assistant.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Likes heavy rain',
  });

  await ctx.assistant.act('memory.retire', { itemID: written.itemID, version: 2 });
  await ctx.assistant.act('memory.restore', { itemID: written.itemID, version: 2 });

  const listed = await ctx.owner.act('memory.notices', {});

  expect(readDone(listed).notices.map((notice) => notice.change)).toStrictEqual([
    'restored',
    'retired',
    'edited',
  ]);
});

test('it keeps each action distinct when a fact is retired and restored in the same version', async () => {
  const ctx = await setupTest();

  const agent = ctx.inThread('orchard');

  const written = await agent.act('memory.remember', {
    ...ctx.labels,
    text: 'The north gate is open',
    subject: 'owner',
  });

  invariant(written.kind === 'done');

  const item = { itemID: written.value.itemID, version: written.value.version };

  const retired = await agent.act('memory.retire', item);
  const restored = await agent.act('memory.restore', item);

  invariant(retired.kind === 'done' && restored.kind === 'done');

  const restarted = await ctx.restart();

  const listed = await readDoneValue(
    restarted.owner.act('memory.notices', { threadID: 'orchard' }),
  );

  expect(listed.notices.map((notice) => [notice.change, notice.actionID])).toStrictEqual([
    ['restored', restored.actionID],
    ['retired', retired.actionID],
    ['remembered', written.actionID],
  ]);
});

test('it leaves an earlier notice unlinked after a rebuild even beside an action on the same item', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'The library closes at six.',
      subject: 'owner',
    }),
  );

  const retired = await ctx.seedUnlinkedRetirement(written.itemID, 'town');

  const restored = await ctx
    .inThread('town')
    .act('memory.restore', { itemID: written.itemID, version: 1 });

  invariant(retired.kind === 'applied' && restored.kind === 'done');

  await seedStaleProjections(ctx.store);

  const restarted = await ctx.restart();
  const listed = await readDoneValue(restarted.owner.act('memory.notices', { threadID: 'town' }));

  expect(listed.notices.map((notice) => [notice.change, notice.actionID])).toStrictEqual([
    ['restored', restored.actionID],
    ['retired', null],
  ]);
});

test('it gives each notice the short ID and the state of its own item', async () => {
  const ctx = await setupTest();

  const rain = await readDoneValue(
    ctx.assistant.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const snow = await readDoneValue(
    ctx.assistant.act('memory.remember', { ...ctx.labels, text: 'Likes snow', subject: 'owner' }),
  );

  await ctx.owner.act('memory.retire', { itemID: rain.itemID, version: 1 });

  const listed = await ctx.owner.act('memory.notices', {});

  expect(readDone(listed).notices).toMatchObject([
    { text: 'Likes snow', shortID: snow.shortID, state: 'active' },
    { text: 'Likes rain', shortID: rain.shortID, state: 'retired' },
  ]);
});

test('it lists at most the limit asked for', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'Likes rain',
    subject: 'owner',
  });

  await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'Likes snow',
    subject: 'owner',
  });

  const listed = await ctx.owner.act('memory.notices', { limit: 1 });

  expect(readDone(listed).notices.map((notice) => 'text' in notice && notice.text)).toStrictEqual([
    'Likes snow',
  ]);
});

test('it says which thread each change came from', async () => {
  const ctx = await setupTest();

  await ctx.inThread('conversation').act('memory.remember', {
    ...ctx.labels,
    text: 'Likes rain',
    subject: 'owner',
  });

  await ctx.inThread('task-beans').act('memory.move-topic', {
    from: { topic: 'Misc', subject: 'owner' },
    to: { topic: 'Weather', subject: 'owner' },
  });

  const listed = await readDoneValue(ctx.owner.act('memory.notices', {}));

  expect(listed.notices).toMatchObject([
    { change: 'moved', threadID: 'task-beans' },
    { change: 'remembered', threadID: 'conversation' },
  ]);
});

test('it lists the changes of one thread, however many another thread made since', async () => {
  const ctx = await setupTest();

  await ctx.inThread('task-beans').act('memory.remember', {
    ...ctx.labels,
    text: 'Grows beans',
    subject: 'owner',
  });

  await ctx.inThread('conversation').act('memory.remember', {
    ...ctx.labels,
    text: 'Likes rain',
    subject: 'owner',
  });

  const listed = await readDoneValue(
    ctx.owner.act('memory.notices', { threadID: 'task-beans', limit: 1 }),
  );

  expect(listed.notices).toMatchObject([{ text: 'Grows beans', threadID: 'task-beans' }]);
});

test('it names the topics of a move in a one-off task, however many moves other threads made since', async () => {
  const ctx = await setupTest();

  const task = `tasks/${crypto.randomUUID()}/${crypto.randomUUID()}`;

  await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'Likes rain',
    subject: 'owner',
  });

  await ctx.inThread(task).act('memory.move-topic', {
    from: { topic: 'Misc', subject: 'owner' },
    to: { topic: 'Weather', subject: 'owner' },
  });

  for (const [from, to] of [
    ['Weather', 'Sky'],
    ['Sky', 'Clouds'],
    ['Clouds', 'Rain'],
  ] as const) {
    await readDoneValue(
      ctx.inThread('conversation').act('memory.move-topic', {
        from: { topic: from, subject: 'owner' },
        to: { topic: to, subject: 'owner' },
      }),
    );
  }

  const listed = await readDoneValue(ctx.owner.act('memory.notices', { threadID: task, limit: 1 }));

  expect(listed.notices).toMatchObject([
    { change: 'moved', topics: { from: 'Misc', to: 'Weather' } },
  ]);
});

test('it keeps each notice across a restart without storing its text in plaintext', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'Hides the spare key under the heron statue',
    subject: 'owner',
  });

  const before = await ctx.owner.act('memory.notices', {});
  const restarted = await ctx.restart();
  const after = await restarted.owner.act('memory.notices', {});

  expect(readDone(after)).toStrictEqual(readDone(before));
  expect(restarted.readStoreText()).not.toInclude('heron statue');
});

test('it gives a notice the owner can undo for a remember the owner approved', async () => {
  const ctx = await startMemoryHost({ startMs: 1_000_000, asksBeforeAssistantChanges: true });

  const asked = await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'Cycles to work',
    subject: 'owner',
  });

  await ctx.approve(readAskedID(asked));

  const listed = await ctx.owner.act('memory.notices', {});

  expect(readDone(listed).notices).toMatchObject([
    { actorID: 'assistant', change: 'remembered', text: 'Cycles to work', undo: 'available' },
  ]);
});

test('it gives one notice when the assistant restores an item whose end time passed', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'Is in Lisbon this week',
      subject: 'owner',
      until: 1_060_000,
    }),
  );

  ctx.clock.advance(60_000);

  await ctx.runWorker('memory.lapse');

  await readDoneValue(ctx.assistant.act('memory.restore', { itemID: written.itemID, version: 1 }));

  const listed = await readDoneValue(ctx.owner.act('memory.notices', {}));

  expect(listed.notices.map((notice) => notice.change)).toStrictEqual(['restored']);
});

test('it names the topic of a move as memory spells it', async () => {
  const ctx = await setupTest();

  await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      topic: 'Town',
      text: 'The market is on Fridays',
      subject: 'owner',
    }),
  );

  await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      topic: 'Places',
      text: 'The cafe opens at eight',
      subject: 'owner',
    }),
  );

  await readDoneValue(
    ctx.assistant.act('memory.move-topic', {
      from: { topic: 'places', subject: 'owner' },
      to: { topic: 'town', subject: 'owner' },
    }),
  );

  const listed = await readDoneValue(ctx.owner.act('memory.notices', {}));

  expect(listed.notices.map((notice) => notice.change)).toStrictEqual([
    'moved',
    'remembered',
    'remembered',
  ]);

  expect(listed.notices.slice(0, 1)).toMatchObject([
    { change: 'moved', items: 1, topics: { from: 'places', to: 'Town' } },
  ]);
});
