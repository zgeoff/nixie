import { expect, onTestFinished, test } from 'bun:test';
import { manualClock } from '@heynixie/core/test-utils';
import { startONNXEncoder } from '@heynixie/encoder-onnx';
import { memoryContext } from '@heynixie/memory';
import type { RecallOutput, RememberInput, WriteOutput } from '@heynixie/memory';
import invariant from 'tiny-invariant';
import { createConceptEncoder } from './create-concept-encoder.ts';
import { startMemory } from './start-memory.ts';
import type { MemoryTestbedOptions } from './start-memory.ts';

async function setupTest(options: Omit<MemoryTestbedOptions, 'clock'> = {}) {
  const clock = manualClock(Date.parse('2031-05-02T08:00:00.000Z'));

  const testbed = await startMemory({ clock, ...options });

  onTestFinished(() => testbed.stop());

  const remember = async (text: string, extra: Partial<RememberInput> = {}) => {
    const written: WriteOutput = await testbed.asOwner('memory.remember', {
      text,
      subject: 'owner',
      eventIDs: [],
      gist: '',
      topic: '',
      triggers: [],
      untilMs: null,
      isPinned: false,
      ...extra,
    });

    if (written.kind !== 'written') {
      throw new Error(`remember refused: ${written.message}`);
    }

    return written;
  };

  const recallTexts = async (query: string): Promise<readonly string[]> => {
    const recalled = await testbed.asAssistant('memory.recall', {
      query,
      includeRetired: false,
      includeHistory: false,
      limit: 20,
    });

    return recalled.items.map((item) => item.text);
  };

  const recallNamed = (item: string, includeHistory = false) =>
    testbed.asOwner('memory.recall', {
      items: [item],
      includeRetired: true,
      includeHistory,
      limit: 20,
    });

  return { clock, ...testbed, remember, recallTexts, recallNamed };
}

test('it recalls an item by the words of a query, with its sources, labels and owner provenance', async () => {
  const ctx = await setupTest();
  const message = await ctx.post('The library on Elm Street closes at six on Sundays');

  const written = await ctx.remember('The Elm Street library closes at six on Sundays', {
    eventIDs: [message.eventID],
    gist: 'library hours',
    topic: 'town/library',
    triggers: ['library'],
  });

  await ctx.remember('Allergic to hazelnuts');

  const recalled = await ctx.asAssistant('memory.recall', {
    query: 'When does the library close on Sundays?',
    includeRetired: false,
    includeHistory: false,
    limit: 20,
  });

  expect(recalled).toStrictEqual({
    kind: 'recalled',
    items: [
      {
        itemID: written.itemID,
        shortID: written.shortID,
        version: 1,
        state: 'active',
        subject: 'owner',
        provenance: 'owner',
        text: 'The Elm Street library closes at six on Sundays',
        gist: 'library hours',
        topic: 'town/library',
        triggers: ['library'],
        isPinned: false,
        untilMs: null,
        createdAtMs: ctx.clock.now(),
        editedAtMs: ctx.clock.now(),
        sources: [{ eventID: message.eventID, isForgotten: false }],
        search: { score: expect.toBePositive() },
      },
    ],
    missing: [],
    searchMode: 'keyword',
  });
});

test('it recalls an item that shares no word with the query through its meaning, once the encoder has run', async () => {
  const encoder = createConceptEncoder({ pets: ['dog', 'puppy', 'walk'] });

  const ctx = await setupTest({ encoder });

  await ctx.remember('Rex the dog needs two walks a day');
  await ctx.remember('Allergic to hazelnuts');

  const before: RecallOutput = await ctx.asAssistant('memory.recall', {
    query: 'puppy',
    includeRetired: false,
    includeHistory: false,
    limit: 20,
  });

  await ctx.runWorkers();

  const after = await ctx.asAssistant('memory.recall', {
    query: 'puppy',
    includeRetired: false,
    includeHistory: false,
    limit: 20,
  });

  expect(before).toMatchObject({ items: [], searchMode: 'hybrid', fallback: 'rebuilding' });
  expect(after.items.map((item) => item.text)).toStrictEqual(['Rex the dog needs two walks a day']);
  expect(after.items[0]?.search).toStrictEqual({ similarity: expect.toBePositive() });
  expect(after.fallback).toBeUndefined();
  expect(encoder.calls).toContainEqual({ text: 'puppy', kind: 'query' });
});

test('it fails a recall whose query the encoder could not encode, and never answers with keywords alone', async () => {
  const encoder = createConceptEncoder({});

  const ctx = await setupTest({ encoder });

  await ctx.remember('Prefers window seats on trains');

  encoder.failWith('the model file is missing');

  const result = await ctx.call('assistant', 'memory.recall', {
    query: 'trains',
    includeRetired: false,
    includeHistory: false,
    limit: 20,
  });

  expect(result).toStrictEqual({
    kind: 'failed',
    reason: 'the preparation failed: the model file is missing',
  });
});

test('it still brings pinned items and keyword matches into a turn when the encoder fails, and says it fell back', async () => {
  const encoder = createConceptEncoder({});

  const ctx = await setupTest({ encoder });
  const pinned = await ctx.remember('Always books an aisle seat', { isPinned: true });
  const matched = await ctx.remember('Takes the early train to Leeds on Mondays');

  for (const index of Array.from({ length: 40 }, (_unused, position) => position)) {
    await ctx.remember(`Shelf ${String(index)} holds a jar of buttons`);
  }

  await ctx.runWorkers();

  encoder.failWith('the model file is missing');

  const context = await ctx.asAssistant('memory.context', {
    threadID: 'conversation',
    text: 'Is the early Leeds train still running on Mondays?',
  });

  expect(context).toMatchObject({
    pinned: [{ itemID: pinned.itemID }],
    triggered: [{ itemID: matched.itemID }],
    searchMode: 'keyword',
    fallback: 'encoder-failed',
  });
});

test('it recalls only the train item of 10 for a query that shares only function words with the others', async () => {
  const ctx = await setupTest();

  for (const text of [
    'Wants retrieved memories to be relevant to the current message',
    'Drinks oat milk flat whites and no coffee after 2pm',
    'Has a sister called Priya who lives in Lisbon',
    'Allergic to hazelnuts and the cat',
    'The dentist is on Tuesday at nine',
    'Works from home on Mondays and Fridays',
    'The library closes at six on Sundays',
    'The spare key sits under the blue flowerpot',
    'Waters the ferns every Tuesday',
  ]) {
    await ctx.remember(text);
  }

  await ctx.remember('Prefers window seats on trains');

  const recalled = await ctx.recallTexts('I need to book a train to Manchester next week');

  expect(recalled).toStrictEqual(['Prefers window seats on trains']);
});

test('it applies one of two approved holds that edit the same version, and refuses the other as stale', async () => {
  const ctx = await setupTest({ heldOperations: ['memory.edit'] });
  const written = await ctx.remember('Lives on Elm Street');

  const first = await ctx.call('assistant', 'memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  const second = await ctx.call('assistant', 'memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Pine Road',
  });

  invariant(first.kind === 'held' && second.kind === 'held', 'the policy holds each edit');

  const settledFirst = await ctx.settle(first.holdID, 'approve');
  const settledSecond = await ctx.settle(second.holdID, 'approve');
  const recalled = await ctx.recallNamed(written.itemID, true);

  expect([settledFirst, settledSecond]).toMatchObject([
    { kind: 'done', value: { kind: 'written', version: 2 } },
    { kind: 'done', value: { kind: 'refused', code: 'STALE_VERSION' } },
  ]);

  expect(recalled.items).toMatchObject([{ version: 2, text: 'Lives on Oak Avenue' }]);
});

test('it refuses an item that cites an unknown event, holds an invisible character, runs too long or ends in the past', async () => {
  const ctx = await setupTest();

  const hiddenSpace = String.fromCodePoint(0x20_0b);

  const base: RememberInput = {
    text: 'Likes rain',
    subject: 'owner',
    eventIDs: [],
    gist: '',
    topic: '',
    triggers: [],
    untilMs: null,
    isPinned: false,
  };

  const unknown = await ctx.asOwner('memory.remember', { ...base, eventIDs: ['no-such-event'] });
  const hidden = await ctx.asOwner('memory.remember', { ...base, text: `Likes${hiddenSpace}rain` });
  const long = await ctx.asOwner('memory.remember', { ...base, text: 'x'.repeat(2001) });

  const longSelf = await ctx.asOwner('memory.remember', {
    ...base,
    subject: 'self',
    text: 'x'.repeat(2001),
  });

  const past = await ctx.asOwner('memory.remember', { ...base, untilMs: ctx.clock.now() });

  const codes = [unknown, hidden, long, past].map(
    (result) => result.kind === 'refused' && result.code,
  );

  expect(codes).toStrictEqual([
    'UNKNOWN_EVENT',
    'INVISIBLE_CHARACTER',
    'TEXT_TOO_LONG',
    'UNTIL_PASSED',
  ]);

  expect(hidden).toMatchObject({ message: expect.stringContaining('U+200B at position 6') });
  expect(longSelf.kind).toBe('written');
});

test('it keeps every version of an edited item, refuses an edit from a stale version, and marks an assistant edit untrusted', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Lives on Elm Street', { topic: 'home' });

  ctx.clock.advance(1000);

  const edited = await ctx.asAssistant('memory.edit', {
    item: written.shortID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  const stale = await ctx.asOwner('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Pine Road',
  });

  const recalled = await ctx.recallNamed(written.itemID, true);
  const elm = await ctx.recallTexts('Elm');
  const oak = await ctx.recallTexts('Oak');

  expect(edited).toStrictEqual({
    kind: 'written',
    itemID: written.itemID,
    shortID: written.shortID,
    version: 2,
  });

  expect(stale).toMatchObject({ kind: 'refused', code: 'STALE_VERSION' });

  expect(recalled.items[0]).toMatchObject({
    text: 'Lives on Oak Avenue',
    topic: 'home',
    provenance: 'untrusted',
    history: [
      { version: 1, actorID: ctx.actors.owner.actorID, text: 'Lives on Elm Street' },
      { version: 2, actorID: ctx.actors.assistant.actorID, text: 'Lives on Oak Avenue' },
    ],
  });

  expect(elm).toStrictEqual([]);
  expect(oak).toStrictEqual(['Lives on Oak Avenue']);
});

test('it takes a retired item out of search and lists, and a restore brings it back', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Waters the ferns every Tuesday');

  await ctx.asOwner('memory.retire', { item: written.itemID, version: 1 });

  const retiredSearch = await ctx.recallTexts('ferns');

  const listed = await ctx.asOwner('memory.recall', {
    includeRetired: false,
    includeHistory: false,
    limit: 20,
  });

  const named = await ctx.recallNamed(written.shortID);

  await ctx.asOwner('memory.restore', { item: written.itemID, version: 1 });

  const restoredSearch = await ctx.recallTexts('ferns');

  expect(retiredSearch).toStrictEqual([]);
  expect(listed.items).toStrictEqual([]);
  expect(named.items[0]?.state).toBe('retired');
  expect(restoredSearch).toStrictEqual(['Waters the ferns every Tuesday']);
});

test('it leaves an item out of search once its end time passes, and the lapse sweep retires it', async () => {
  const ctx = await setupTest();

  const written = await ctx.remember('The plumber comes on Friday', {
    untilMs: ctx.clock.now() + 30_000,
  });

  ctx.clock.advance(30_000);

  const lapsedSearch = await ctx.recallTexts('plumber');

  await ctx.runWorkers();

  const named = await ctx.recallNamed(written.itemID);
  const restored = await ctx.asOwner('memory.restore', { item: written.itemID, version: 1 });

  expect(lapsedSearch).toStrictEqual([]);
  expect(named.items[0]?.state).toBe('retired');
  expect(restored).toMatchObject({ kind: 'refused', code: 'UNTIL_PASSED' });
});

test('it brings pinned items and close matches into a turn, and refuses a pin past the pinned core budget', async () => {
  const encoder = createConceptEncoder({ pets: ['dog', 'puppy'], trains: ['train', 'rail'] });

  const ctx = await setupTest({ encoder, pinnedCoreTokens: 6 });
  const pinned = await ctx.remember('Name is Robin', { isPinned: true });
  const dog = await ctx.remember('Has a dog called Rex');

  await ctx.remember('Prefers window seats on trains');

  const tooMuch = await ctx.asOwner('memory.pin', { item: dog.itemID, version: 1, isPinned: true });

  await ctx.runWorkers();

  const context = await ctx.asAssistant('memory.context', {
    threadID: 'thread-1',
    text: 'Should I get a puppy?',
  });

  expect(tooMuch).toMatchObject({ kind: 'refused', code: 'PINNED_CORE_FULL' });
  expect(context.pinned.map((item) => item.itemID)).toStrictEqual([pinned.itemID]);
  expect(context.triggered.map((item) => item.itemID)).toStrictEqual([dog.itemID]);
  expect(context.searchMode).toBe('hybrid');
});

test('it forgets an item everywhere: recall, search after a restart, its history, and the files on disk', async () => {
  const ctx = await setupTest();

  const written = await ctx.remember('Keeps the spare key under the blue flowerpot', {
    gist: 'spare key place',
    triggers: ['spare key'],
  });

  await ctx.remember('Allergic to hazelnuts');

  const forgotten = await ctx.asOwner('memory.forget', { item: written.shortID, version: 1 });
  const searchedAtOnce = await ctx.recallTexts('flowerpot');

  await ctx.restart();

  const searchedAfterRestart = await ctx.recallTexts('flowerpot');
  const named = await ctx.recallNamed(written.itemID);
  const storeText = await ctx.readStoreText();
  const again = await ctx.remember('Keeps the spare key in the shed');

  expect(forgotten).toStrictEqual({ kind: 'forgotten', itemID: written.itemID });
  expect(searchedAtOnce).toStrictEqual([]);
  expect(searchedAfterRestart).toStrictEqual([]);
  expect(named).toStrictEqual({ kind: 'recalled', items: [], missing: [written.itemID] });
  expect(storeText).not.toInclude('flowerpot');
  expect(storeText).not.toInclude('spare key place');
  expect(again.shortID).not.toBe(written.shortID);
});

test('it keeps an item whose cited message is forgotten, and shows that source as forgotten', async () => {
  const ctx = await setupTest();
  const message = await ctx.post('My sister Priya lives in Lisbon');

  const written = await ctx.remember('Has a sister called Priya who lives in Lisbon', {
    eventIDs: [message.eventID],
  });

  await ctx.forgetMessage(message.messageID);

  const recalled = await ctx.recallNamed(written.itemID);

  expect(recalled.items[0]?.sources).toStrictEqual([
    { eventID: message.eventID, isForgotten: true },
  ]);

  expect(recalled.items[0]?.text).toBe('Has a sister called Priya who lives in Lisbon');
});

test('it keeps no item text, label or trigger in the store files, and finds items again after a restart', async () => {
  const ctx = await setupTest();

  await ctx.remember('Prefers oat milk in coffee', {
    gist: 'coffee order',
    topic: 'food/drinks',
    triggers: ['oat milk'],
  });

  await ctx.remember('Allergic to hazelnuts');
  await ctx.restart();

  const storeText = await ctx.readStoreText();
  const found = await ctx.recallTexts('coffee');

  expect(storeText).not.toInclude('oat milk');
  expect(storeText).not.toInclude('coffee order');
  expect(storeText).not.toInclude('food/drinks');
  expect(found).toStrictEqual(['Prefers oat milk in coffee']);
});

test('it hands the model loop a pinned block through memoryContext', async () => {
  const ctx = await setupTest();

  const readContext = memoryContext({
    callContext: (input) => ctx.call('assistant', 'memory.context', input),
  });

  const pinned = await ctx.call('assistant', 'memory.remember', {
    text: 'Name is Robin',
    subject: 'owner',
    eventIDs: [],
    gist: '',
    topic: '',
    triggers: [],
    untilMs: null,
    isPinned: true,
  });

  const blocks = await readContext(
    { threadID: 'thread-1', text: 'hello' },
    new AbortController().signal,
  );

  const itemID =
    pinned.kind === 'done' && pinned.value.kind === 'written' ? pinned.value.itemID : '';

  expect(blocks).toStrictEqual([
    {
      title: 'Pinned memory',
      text: expect.stringContaining('written by the assistant] Name is Robin'),
      sources: [{ type: 'memory-item', id: itemID }],
    },
  ]);
});

// The model files never download in a test; this runs only where NIXIE_ENCODER_DIR holds them.
test.skipIf(process.env['NIXIE_ENCODER_DIR'] === undefined)(
  'it recalls an item by a paraphrased question that shares no keyword, with the real encoder',
  async () => {
    const encoder = await startONNXEncoder(process.env['NIXIE_ENCODER_DIR'] ?? '');

    onTestFinished(() => encoder.close());

    const ctx = await setupTest({ encoder });

    await ctx.remember('The boiler service is booked for the 14th');
    await ctx.remember('Ana cannot digest lactose');
    await ctx.remember('The car insurance renews in March');
    await ctx.runWorkers();

    const found = await ctx.recallTexts('when is the heating engineer coming');

    expect(found[0]).toBe('The boiler service is booked for the 14th');
  },
);
