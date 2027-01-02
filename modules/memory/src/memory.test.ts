import { expect, test } from 'bun:test';
import { DAY_MS } from './constants.ts';
import { toItemID } from './items/to-item-id.ts';
import { readDoneValue } from './test-utils/read-done.ts';
import { startMemoryHost } from './test-utils/start-memory-host.ts';

function setupTest() {
  return startMemoryHost();
}

test('it shows an item to its own agent alone, until it is marked system', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.juniper.act('memory.remember', {
      ...ctx.labels,
      text: 'The bins go out on Fridays',
      subject: 'owner',
    }),
  );

  const own = await readDoneValue(ctx.juniper.act('memory.recall', { query: 'bins' }));
  const hidden = await readDoneValue(ctx.assistant.act('memory.recall', { query: 'bins' }));

  await ctx.juniper.act('memory.mark-system', {
    items: [{ itemID: written.itemID, version: 1 }],
    isSystem: true,
  });

  const shared = await readDoneValue(ctx.assistant.act('memory.recall', { query: 'bins' }));

  await ctx.owner.act('memory.mark-system', {
    items: [{ itemID: written.itemID, version: 1 }],
    isSystem: false,
  });

  const taken = await readDoneValue(ctx.assistant.act('memory.recall', { query: 'bins' }));

  expect([own, hidden, shared, taken]).toStrictEqual([
    expect.objectContaining({ items: [expect.objectContaining({ agentID: 'juniper' })] }),
    expect.objectContaining({ items: [] }),
    expect.objectContaining({ items: [expect.objectContaining({ isSystem: true })] }),
    expect.objectContaining({ items: [] }),
  ]);
});

test('it refuses an agent a move of a system item the user made', async () => {
  const ctx = await setupTest();

  const item = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Store paint in the cellar.',
      subject: 'owner',
      isSystem: true,
    }),
  );

  const moved = await ctx.assistant.act('memory.move-topic', {
    items: [item.itemID],
    to: { topic: 'Workshop', subject: 'owner' },
  });

  expect(moved).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'not-own',
      message: `You can move only items you made. You did not make ${item.shortID}, so nothing moved.`,
    },
  });
});

test('it keeps an item system from the start when it is remembered as system', async () => {
  const ctx = await setupTest();

  await ctx.juniper.act('memory.remember', {
    ...ctx.labels,
    text: 'Allergic to walnuts',
    subject: 'owner',
    isSystem: true,
  });

  const found = await readDoneValue(ctx.assistant.act('memory.recall', { query: 'walnuts' }));

  expect(found).toMatchObject({ items: [{ agentID: 'juniper', isSystem: true }] });
});

test('it gives neither agent an item the user wrote until the user marks it system', async () => {
  const ctx = await setupTest();

  const item = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const personal = await readDoneValue(ctx.owner.act('memory.recall', {}));
  const first = await readDoneValue(ctx.assistant.act('memory.recall', {}));
  const other = await readDoneValue(ctx.juniper.act('memory.recall', {}));

  await ctx.owner.act('memory.mark-system', {
    items: [{ itemID: item.itemID, version: item.version }],
    isSystem: true,
  });

  const shared = await readDoneValue(ctx.assistant.act('memory.recall', {}));
  const alsoShared = await readDoneValue(ctx.juniper.act('memory.recall', {}));

  expect({ personal, first, other, shared, alsoShared }).toMatchObject({
    personal: { items: [{ agentID: null, isSystem: false }] },
    first: { items: [] },
    other: { items: [] },
    shared: { items: [{ agentID: null, isSystem: true }] },
    alsoShared: { items: [{ agentID: null, isSystem: true }] },
  });
});

test('it lists only the system items or one agent items when asked', async () => {
  const ctx = await setupTest();

  const mine = await readDoneValue(
    ctx.assistant.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const shared = await readDoneValue(
    ctx.juniper.act('memory.remember', {
      ...ctx.labels,
      text: 'Likes snow',
      subject: 'owner',
      isSystem: true,
    }),
  );

  const system = await readDoneValue(
    ctx.owner.act('memory.list', { state: 'active', whose: 'system' }),
  );

  const own = await readDoneValue(
    ctx.owner.act('memory.list', { state: 'active', whose: { agentID: 'assistant' } }),
  );

  expect([system.total, system.items, own.total, own.items]).toMatchObject([
    1,
    [{ item: { itemID: shared.itemID } }],
    1,
    [{ item: { itemID: mine.itemID } }],
  ]);
});

test.each([
  ['memory.edit', { version: 1, text: 'Changed' }],
  ['memory.retire', { version: 1 }],
  ['memory.restore', { version: 1 }],
] as const)('it answers %s for an item out of reach as for an unknown ID', async (name, rest) => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.juniper.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const hidden = await ctx.assistant.act(name, { ...rest, itemID: written.itemID });

  const unknown = await ctx.assistant.act(name, {
    ...rest,
    itemID: toItemID('00000000-0000-4000-8000-0000000000ff'),
  });

  expect({ ...hidden, actionID: '' }).toStrictEqual({ ...unknown, actionID: '' });
});

test('it answers a forget of an item out of reach as for an unknown ID', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.juniper.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const forgotten = await ctx.assistant.act('memory.forget', {
    items: [{ itemID: written.itemID, version: 1, state: 'active' }],
  });

  expect(forgotten).toMatchObject({ kind: 'refused', refusal: { kind: 'stale-items' } });
});

test('it answers a mark of an item out of reach as for an unknown ID', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.juniper.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const marked = await ctx.assistant.act('memory.mark-system', {
    items: [{ itemID: written.itemID, version: 1 }],
    isSystem: true,
  });

  expect(marked).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it lets another agent edit a system item, and keeps it the maker own and system', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.juniper.act('memory.remember', {
      ...ctx.labels,
      text: 'Likes rain',
      subject: 'owner',
      isSystem: true,
    }),
  );

  await ctx.assistant.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Likes drizzle',
  });

  const read = await readDoneValue(ctx.juniper.act('memory.recall', { itemIDs: [written.itemID] }));

  expect(read).toMatchObject({
    items: [{ text: 'Likes drizzle', agentID: 'juniper', isSystem: true }],
  });
});

test('it refuses to forget a system item another agent made', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.juniper.act('memory.remember', {
      ...ctx.labels,
      text: 'Likes rain',
      subject: 'owner',
      isSystem: true,
    }),
  );

  const refused = await ctx.assistant.act('memory.forget', {
    items: [{ itemID: written.itemID, version: 1, state: 'active' }],
  });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'not-own' } });
});

test('it refuses to make another agent item agent level', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.juniper.act('memory.remember', {
      ...ctx.labels,
      text: 'Likes rain',
      subject: 'owner',
      isSystem: true,
    }),
  );

  const refused = await ctx.assistant.act('memory.mark-system', {
    items: [{ itemID: written.itemID, version: 1 }],
    isSystem: false,
  });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'not-own' } });
});

test('it marks none of the items of a mark that names one out of reach', async () => {
  const ctx = await setupTest();

  const mine = await readDoneValue(
    ctx.assistant.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const theirs = await readDoneValue(
    ctx.juniper.act('memory.remember', { ...ctx.labels, text: 'Likes snow', subject: 'owner' }),
  );

  await ctx.assistant.act('memory.mark-system', {
    items: [
      { itemID: mine.itemID, version: 1 },
      { itemID: theirs.itemID, version: 1 },
    ],
    isSystem: true,
  });

  const read = await readDoneValue(ctx.owner.act('memory.recall', { itemIDs: [mine.itemID] }));

  expect(read).toMatchObject({ items: [{ isSystem: false }] });
});

test('it marks a retired item', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  await ctx.assistant.act('memory.retire', { itemID: written.itemID, version: 1 });

  await ctx.assistant.act('memory.mark-system', {
    items: [{ itemID: written.itemID, version: 1 }],
    isSystem: true,
  });

  const read = await readDoneValue(ctx.juniper.act('memory.recall', { itemIDs: [written.itemID] }));

  expect(read).toMatchObject({ items: [{ state: 'retired', isSystem: true }] });
});

test('it forgets only what an agent made when it forgets everything', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'Likes rain',
    subject: 'owner',
  });

  await ctx.juniper.act('memory.remember', {
    ...ctx.labels,
    text: 'Likes snow',
    subject: 'owner',
    isSystem: true,
  });

  await ctx.assistant.act('memory.forget', { all: true });

  const left = await readDoneValue(ctx.owner.act('memory.recall', {}));

  expect(left).toMatchObject({ items: [{ text: 'Likes snow' }] });
});

test('it keeps a topic spelling to the items the writer can find', async () => {
  const ctx = await setupTest();

  await ctx.juniper.act('memory.remember', {
    ...ctx.labels,
    topic: 'Garden/SHED',
    text: 'Keeps the rake in the shed',
    subject: 'owner',
  });

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      topic: 'garden/shed',
      text: 'The shed is green',
      subject: 'owner',
    }),
  );

  const read = await readDoneValue(ctx.owner.act('memory.recall', { itemIDs: [written.itemID] }));

  expect(read).toMatchObject({ items: [{ topic: 'garden/shed' }] });
});

test("it names the agent on another agent's system note about itself", async () => {
  const ctx = await setupTest();

  await ctx.juniper.act('memory.remember', {
    ...ctx.labels,
    text: 'I ramble in summaries',
    subject: 'self',
    isSystem: true,
  });

  const index = await ctx.readIndexText();

  expect(index).toContain('About Juniper, in its own words:');
});

test("it names the agent wherever another reads that agent's system note about itself", async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.juniper.act('memory.remember', {
      ...ctx.labels,
      gist: 'how I summarize',
      text: 'I ramble in summaries',
      subject: 'self',
      isSystem: true,
    }),
  );

  ctx.clock.advance(3 * DAY_MS);

  const notices = await readDoneValue(ctx.assistant.act('memory.notices', {}));
  const unused = await readDoneValue(ctx.assistant.act('memory.list-unused', { days: 1 }));

  const versions = await readDoneValue(
    ctx.assistant.act('memory.read-versions', {
      versions: [{ itemID: written.itemID, version: 1 }],
      threadID: 'thread-1',
      untilMs: 0,
    }),
  );

  const gist = await ctx.readGist('may-recall', written.itemID);
  const found = await ctx.readFoundItems('summaries', 'assistant');

  expect({
    notices: notices.notices,
    unused: unused.items,
    versions: versions.versions,
    gist,
    found: found.map((item) => item.words),
  }).toMatchObject({
    notices: [{ about: 'Juniper' }],
    unused: [{ about: 'Juniper' }],
    versions: [{ about: 'Juniper' }],
    gist: 'how I summarize (about Juniper, in its own words)',
    found: ['I ramble in summaries (about Juniper, in its own words)'],
  });
});

test('it names the agent on a notice of its self-note, after an edit made the memory about you', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.juniper.act('memory.remember', {
      ...ctx.labels,
      text: 'I ramble in summaries',
      subject: 'self',
      isSystem: true,
    }),
  );

  await readDoneValue(
    ctx.juniper.act('memory.edit', {
      itemID: written.itemID,
      version: 1,
      text: 'They like short summaries',
      subject: 'owner',
    }),
  );

  const read = await readDoneValue(ctx.assistant.act('memory.notices', {}));

  const abouts = read.notices.map((notice) => ('about' in notice ? notice.about : null));

  expect(abouts).toStrictEqual([null, 'Juniper']);
});

test('it names the agent that an item belongs to, to every other agent, whoever edits it', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.juniper.act('memory.remember', {
      ...ctx.labels,
      text: 'Likes rain',
      subject: 'owner',
      isSystem: true,
    }),
  );

  const recall = { itemIDs: [written.itemID] };

  const before = [
    await readDoneValue(ctx.juniper.act('memory.recall', recall)),
    await readDoneValue(ctx.assistant.act('memory.recall', recall)),
  ];

  await readDoneValue(
    ctx.assistant.act('memory.edit', {
      itemID: written.itemID,
      version: 1,
      text: 'Likes drizzle',
    }),
  );

  const after = [
    await readDoneValue(ctx.juniper.act('memory.recall', recall)),
    await readDoneValue(ctx.assistant.act('memory.recall', recall)),
  ];

  const unnamed: unknown = expect.not.objectContaining({ agentName: expect.anything() });

  expect({ before, after }).toMatchObject({
    before: [{ items: [unnamed] }, { items: [{ agentName: 'Juniper' }] }],
    after: [{ items: [unnamed] }, { items: [{ text: 'Likes drizzle', agentName: 'Juniper' }] }],
  });
});

test('it opens a session index with only what its agent can find', async () => {
  const ctx = await setupTest();

  await ctx.juniper.act('memory.remember', {
    ...ctx.labels,
    gist: 'rake place',
    text: 'Keeps the rake in the shed',
    subject: 'owner',
  });

  const index = await ctx.readIndexText();

  expect(index).toBeNull();
});

test('it cites no item that the writer can not open', async () => {
  const ctx = await setupTest();

  const theirs = await readDoneValue(
    ctx.juniper.act('memory.remember', { ...ctx.labels, text: 'Likes snow', subject: 'owner' }),
  );

  const written = await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    sourceIDs: [{ type: 'memory.item', id: theirs.itemID }],
    text: 'Likes rain',
    subject: 'owner',
  });

  expect(written).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'unknown-source' },
  });
});

test('it refuses to forget an item through the log, whoever made it', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.juniper.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const forgotten = await ctx.assistant.act('kernel.forget', {
    subject: { type: 'memory.item', id: written.itemID },
  });

  expect(forgotten).toMatchObject({
    kind: 'refused',
    refusal: { code: 'never-forgotten', endedBy: 'memory' },
  });
});

test.each([
  ['the first item it moved', 0],
  ['the last item it moved', 1],
])(
  'it counts only what the reader can see in the notice of a move that marked %s system',
  async (_name, marked) => {
    const ctx = await setupTest();

    const remembered = [];

    for (const text of ['The cafe opens at eight', 'The library opens at ten']) {
      const written = await readDoneValue(
        ctx.juniper.act('memory.remember', {
          ...ctx.labels,
          text,
          topic: 'Places',
          subject: 'owner',
        }),
      );

      remembered.push(written.itemID);
    }

    await readDoneValue(
      ctx.juniper.act('memory.move-topic', {
        from: { topic: 'Places', subject: 'owner' },
        to: { topic: 'Town', subject: 'owner' },
      }),
    );

    // the move wrote the second version of each
    await readDoneValue(
      ctx.owner.act('memory.mark-system', {
        items: remembered.slice(marked, marked + 1).map((itemID) => ({ itemID, version: 2 })),
        isSystem: true,
      }),
    );

    const listed = await readDoneValue(ctx.assistant.act('memory.notices', {}));

    expect(listed.notices.filter((notice) => notice.change === 'moved')).toMatchObject([
      { change: 'moved', items: 1 },
    ]);
  },
);
