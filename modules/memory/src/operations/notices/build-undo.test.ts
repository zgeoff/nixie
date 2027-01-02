import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import invariant from 'tiny-invariant';
import { readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { readRecalled } from '../../test-utils/read-recalled.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

async function setupTest() {
  const ctx = await startMemoryHost({ startMs: 1_000_000 });

  return {
    ...ctx,
    readNoticeIDs: async () => {
      const listed = await readDoneValue(ctx.owner.act('memory.notices', {}));

      return listed.notices.map((notice) => notice.noticeID);
    },
  };
}

test('it retires an item the assistant wrote when the owner undoes its notice, and adds no notice for the undo', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Cycles to work',
      subject: 'owner',
    }),
  );

  const [noticeID = ''] = await ctx.readNoticeIDs();
  const undone = await ctx.owner.act('memory.undo', { notice: noticeID });
  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });
  const notices = await ctx.owner.act('memory.notices', {});

  expect(readDone(undone)).toStrictEqual(written);

  expect(readRecalled(recalled).items).toMatchObject([
    { state: 'retired', text: 'Cycles to work' },
  ]);

  expect(readDone(notices).notices).toMatchObject([{ noticeID, state: 'retired', undo: 'undone' }]);
});

test('it answers a repeated undo with the first result and changes nothing more', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'Cycles to work',
    subject: 'owner',
  });

  const [noticeID = ''] = await ctx.readNoticeIDs();
  const first = await ctx.owner.act('memory.undo', { notice: noticeID });
  const changeIDs = await ctx.readChangeIDs();
  const retried = await ctx.owner.act('memory.undo', { notice: noticeID });
  const changeIDsAfter = await ctx.readChangeIDs();

  expect(readDone(retried)).toStrictEqual(readDone(first));
  expect(changeIDsAfter).toStrictEqual(changeIDs);
});

test("it brings back the text before an assistant's edit as a new version with that text's provenance", async () => {
  const ctx = await setupTest();

  const owned = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'Lives on Elm Street',
      subject: 'owner',
    }),
  );

  const planted = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Works at the bakery',
      subject: 'owner',
    }),
  );

  await ctx.assistant.act('memory.edit', {
    itemID: owned.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  await ctx.assistant.act('memory.edit', {
    itemID: planted.itemID,
    version: 1,
    text: 'Works at the mill',
  });

  const listed = await readDoneValue(ctx.owner.act('memory.notices', {}));

  const edits = listed.notices.filter((notice) => notice.change === 'edited');

  for (const edit of edits) {
    await ctx.owner.act('memory.undo', { notice: edit.noticeID });
  }

  const recalled = await ctx.owner.act('memory.recall', {
    itemIDs: [owned.itemID, planted.itemID],
  });

  expect(readRecalled(recalled).items).toMatchObject([
    { version: 3, state: 'active', text: 'Lives on Elm Street', provenance: 'owner' },
    { version: 3, state: 'active', text: 'Works at the bakery', provenance: 'untrusted' },
  ]);
});

test('it refuses an undo once the owner changed the item after the notice, and changes nothing', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Cycles to work',
      subject: 'owner',
    }),
  );

  const [noticeID = ''] = await ctx.readNoticeIDs();

  await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Cycles to work in summer',
  });

  const changeIDs = await ctx.readChangeIDs();
  const undo = await ctx.owner.act('memory.undo', { notice: noticeID });
  const changeIDsAfter = await ctx.readChangeIDs();

  expect(undo).toMatchObject({ kind: 'refused', refusal: { kind: 'stale' } });
  expect(changeIDsAfter).toStrictEqual(changeIDs);
});

test('it refuses an undo once the item lapsed after the notice', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'Is in Lisbon this week',
    subject: 'owner',
    until: 1_060_000,
  });

  const [noticeID = ''] = await ctx.readNoticeIDs();

  ctx.clock.advance(60_000);

  await ctx.runWorker('memory.lapse');

  const undo = await ctx.owner.act('memory.undo', { notice: noticeID });
  const notices = await ctx.owner.act('memory.notices', {});

  expect(undo).toMatchObject({ kind: 'refused', refusal: { kind: 'stale' } });

  expect(readDone(notices).notices).toMatchObject([
    { noticeID, state: 'retired', undo: 'changed-since' },
  ]);
});

test('it restores an item the assistant retired when the owner undoes the notice', async () => {
  const ctx = await setupTest();

  const retired = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Takes the early train',
      subject: 'owner',
    }),
  );

  await ctx.assistant.act('memory.retire', { itemID: retired.itemID, version: 1 });

  const [noticeID = ''] = await ctx.readNoticeIDs();

  await ctx.owner.act('memory.undo', { notice: noticeID });

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [retired.itemID] });

  expect(readRecalled(recalled).items).toMatchObject([{ itemID: retired.itemID, state: 'active' }]);
});

test('it keeps an undo available across a restart', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Cycles to work',
      subject: 'owner',
    }),
  );

  const [noticeID = ''] = await ctx.readNoticeIDs();
  const restarted = await ctx.restart();
  const undone = await restarted.owner.act('memory.undo', { notice: noticeID });

  expect(readDone(undone)).toStrictEqual(written);
});

test('it restores the earlier words and citations on undo and keeps them after replay', async () => {
  const ctx = await setupTest();
  const kept = await ctx.writeLetter();
  const added = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'Keeps the ledger on the bottom shelf',
      subject: 'owner',
      sourceIDs: [kept],
    }),
  );

  await readDoneValue(
    ctx.assistant.act('memory.edit', {
      itemID: written.itemID,
      version: 1,
      text: 'Keeps the ledger beside the window',
      sourceIDs: [added],
    }),
  );

  const query = { itemIDs: [written.itemID], includeHistory: true };

  const edited = await ctx.owner.act('memory.recall', query);
  const notices = await readDoneValue(ctx.owner.act('memory.notices', {}));

  const notice = notices.notices.find((entry) => entry.change === 'edited');

  invariant(notice !== undefined, 'the edit can be undone');

  const undone = await ctx.owner.act('memory.undo', { notice: notice.noticeID });

  await seedStaleProjections(ctx.store);

  const restarted = await ctx.restart();
  const restored = await restarted.owner.act('memory.recall', query);
  const events = await restarted.readOpenedLog();

  const versions = events.filter(
    (event) =>
      event.envelope.subject.id === written.itemID &&
      ['memory.item-written', 'memory.item-edited'].includes(event.envelope.kind),
  );

  expect(
    readRecalled(edited).items.map((entry) => entry.sources.map((source) => source.source)),
  ).toStrictEqual([[kept, added]]);

  expect(readDone(undone)).toMatchObject({ version: 3 });

  expect(readRecalled(restored).items).toMatchObject([
    {
      itemID: written.itemID,
      version: 3,
      text: 'Keeps the ledger on the bottom shelf',
      sources: [{ source: kept, isForgotten: false, words: 'the letters.letter' }],
    },
  ]);

  expect(
    versions.map((event) =>
      event.envelope.references.filter((reference) => reference.role === 'cites'),
    ),
  ).toStrictEqual([[], [], []]);
});

test.each([
  { from: 'self', to: 'owner', effects: ['memory.change-owner', 'memory.change-self'] },
  { from: 'owner', to: 'self', effects: ['memory.change-self', 'memory.change-owner'] },
  { from: 'owner', to: 'shared', effects: ['memory.change-shared', 'memory.change-owner'] },
] as const)(
  'it tells the rules of both subjects when the conversation undoes a move from $from to $to',
  async (row) => {
    const judged: (readonly string[])[] = [];

    const ctx = await startMemoryHost({
      onJudged: (operation, _input, effects) => {
        if (operation === 'memory.undo') {
          judged.push(effects);
        }
      },
    });

    const fact = await readDoneValue(
      ctx.owner.act('memory.remember', {
        ...ctx.labels,
        isSystem: true,
        text: 'Answers too long',
        subject: row.from,
      }),
    );

    const conversation = ctx.inThread('conversation');

    await conversation.act('memory.edit', { itemID: fact.itemID, version: 1, subject: row.to });

    const changeIDs = await ctx.readChangeIDs();

    await readDoneValue(conversation.act('memory.undo', { notice: changeIDs.at(-1) ?? '' }));

    expect(judged[0]).toStrictEqual(['memory.undo', ...row.effects]);
  },
);

test('it tells the rules of one subject when the conversation undoes an edit that moved nothing', async () => {
  const judged: (readonly string[])[] = [];

  const ctx = await startMemoryHost({
    onJudged: (operation, _input, effects) => {
      if (operation === 'memory.undo') {
        judged.push(effects);
      }
    },
  });

  const fact = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'Cycles to work',
      subject: 'owner',
    }),
  );

  const conversation = ctx.inThread('conversation');

  await conversation.act('memory.edit', { itemID: fact.itemID, version: 1, text: 'Walks to work' });

  const changeIDs = await ctx.readChangeIDs();

  await readDoneValue(conversation.act('memory.undo', { notice: changeIDs.at(-1) ?? '' }));

  expect(judged[0]).toStrictEqual(['memory.undo', 'memory.change-owner']);
});

test("it moves a fact back to the assistant itself on the user's own undo", async () => {
  const ctx = await startMemoryHost();

  const fact = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'Answers too long',
      subject: 'self',
    }),
  );

  await ctx
    .inThread('conversation')
    .act('memory.edit', { itemID: fact.itemID, version: 1, subject: 'owner' });

  const changeIDs = await ctx.readChangeIDs();

  await readDoneValue(ctx.owner.act('memory.undo', { notice: changeIDs.at(-1) ?? '' }));

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [fact.itemID] });

  expect(readRecalled(recalled).items.map((item) => item.subject)).toStrictEqual(['self']);
});

test('it refuses an undo of a change the owner made, which has no notice', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Allergic to hazelnuts',
    subject: 'owner',
  });

  const [changeID = ''] = await ctx.readChangeIDs();
  const undo = await ctx.owner.act('memory.undo', { notice: changeID });

  expect(undo).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it refuses the undo of a notice whose item was forgotten', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Cycles to work',
      subject: 'owner',
    }),
  );

  const [noticeID = ''] = await ctx.readNoticeIDs();

  await ctx.owner.act('memory.forget', {
    items: [{ itemID: written.itemID, version: 1, state: 'active' }],
  });

  const undo = await ctx.owner.act('memory.undo', { notice: noticeID });

  expect(undo).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it restores an item whose end time passed since the assistant retired it, without that end time', async () => {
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

  await ctx.assistant.act('memory.retire', { itemID: written.itemID, version: 1 });

  const [noticeID = ''] = await ctx.readNoticeIDs();

  ctx.clock.advance(60_000);

  await readDoneValue(ctx.owner.act('memory.undo', { notice: noticeID }));

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });
  const notices = await readDoneValue(ctx.owner.act('memory.notices', {}));

  expect([readRecalled(recalled).items, notices.notices]).toMatchObject([
    [{ state: 'active', untilMs: null }],
    [{ noticeID, change: 'retired', undo: 'undone' }],
  ]);
});
