import { expect, test } from 'bun:test';
import type { Actor, WriteTx } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { z } from 'zod';
import type { DeskAnswer } from '../test-utils/build-desk.ts';
import { buildJobs } from '../test-utils/build-jobs.ts';
import { buildDesk, buildScript } from '../test-utils/index.ts';
import type { DeskScope } from '../test-utils/index.ts';
import { threads } from '../threads.ts';
import type { Text } from '../types.ts';

async function setupTest() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };

  const entrySchema = z.object({
    messageID: z.string(),
    who: z.string(),
    from: z.unknown().optional(),
    text: z.string().nullable(),
    pasted: z.unknown().optional(),
    isCut: z.boolean(),
  });

  const pageSchema = z.object({ entries: z.array(entrySchema), next: z.string().nullable() });
  const answers: Record<string, DeskAnswer> = {};
  const session = buildFakeEncoderSession({ meanings: { flat: 1, apartment: 1, cake: 2 } });

  const searching = search.create({
    openKeywordIndex: buildFakeKeywordIndex,
    encoder: { id: 'fake-1', open: () => Promise.resolve(session) },
    excludedWords: ['Wren'],
    report: () => {},
  });

  const desk = buildDesk({
    model: (transcript, signal) => buildScript(answers)(transcript, signal),
  });

  const jobs = buildJobs(desk);

  const service = threads.create({
    actorID: assistant.id,
    userID: user.id,
    operationsFor: () => ['jobs.note', 'threads.read'],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
    isRecordSearchable: true,
  });

  const host = await startTestHost({
    features: [desk.feature, jobs.feature],
    services: [searching, service],
    actors: [user, assistant],
  });

  await host.write(desk.feature, (tx) =>
    desk.work.open(tx.wired, { id: 'home', name: 'home', cause: [] }),
  );

  const inDesk = <T>(work: (tx: WriteTx<DeskScope>) => Promise<T>): Promise<T> =>
    host.write(desk.feature, work);

  const readPage = async (input: object, threadID = 'home') => {
    const result = await host.host
      .capability(assistant, ['threads.read'], {
        cause: [{ type: 'threads.thread', id: threadID }],
      })
      .actByName('threads.read', input);

    return result.kind === 'done' ? pageSchema.parse(result.value) : result;
  };

  return {
    clock: host.clock,
    answers,
    readPage,
    readTexts: async (input: object, threadID?: string) => {
      const page = await readPage(input, threadID);

      return 'entries' in page ? page.entries.map((entry) => [entry.who, entry.text]) : page;
    },

    // A message from the user, and the thread's answer to it.
    say: async (words: string) => {
      await host.host.capability(user, ['desk.post']).act('desk.post', { threadID: 'home', words });
      await host.runWorker('threads.desk-1');
    },
    tell: (threadID: string, value: Text, from?: string) =>
      inDesk((tx) =>
        desk.messages.deliver(tx.wired, threadID, 'text', {
          key: JSON.stringify(value),
          value,
          copies: [],
          wake: false,
          ...(from === undefined ? {} : { from: { thread: from } }),
        }),
      ),
    tellAll: (texts: readonly string[]) =>
      inDesk(async (tx) => {
        for (const text of texts) {
          await desk.messages.deliver(tx.wired, 'home', 'text', {
            key: text,
            value: { text },
            copies: [],
            wake: false,
          });
        }
      }),
    sendMemo: (words: string) =>
      host.write(jobs.feature, (tx) =>
        jobs.messages.deliver(tx.wired, 'home', 'memo', {
          key: words,
          value: { text: words },
          copies: [],
          wake: false,
        }),
      ),
    startJob: async (name: string, brief: string) => {
      const started = await host.capability().actByName('jobs.start', { name, brief });

      return started.kind === 'done' ? z.string().parse(started.value) : JSON.stringify(started);
    },
    endJob: (id: string) =>
      inDesk(async (tx) => {
        await desk.begin(tx.wired, id, 'run-1');
        await desk.work.finish(tx.wired, id, { leave: 'ended' });
      }),
    beginHome: (operations: readonly string[]) =>
      inDesk((tx) =>
        desk.work.begin(tx.wired, 'home', { run: { type: 'desk.run', id: 'run-1' }, operations }),
      ),
    readTranscript: () => host.read(desk.feature, (tx) => desk.readTranscript(tx, 'home')),
    encode: async () => {
      await host.runWorker('search.threads-encode-search-record');
      await host.runWorker('search.threads-encode-search-record');
    },
    readEncoded: () => session.encoded.map((one) => one.text),
  };
}

test('it reads what the user and the thread said, oldest first', async () => {
  const ctx = await setupTest();

  ctx.answers['the user: when is the party'] = { text: 'The party is on the ninth' };

  await ctx.say('when is the party');

  const read = await ctx.readTexts({});

  expect(read).toStrictEqual([
    ['user', 'when is the party'],
    ['assistant', 'The party is on the ninth'],
  ]);
});

test('it reads one page at a time, newest first when asked, and a to that meets a from reads each once', async () => {
  const ctx = await setupTest();

  await ctx.say('plums');

  ctx.clock.advance(1000);

  await ctx.say('pears');
  await ctx.say('figs');

  const newest = { order: 'newest', limit: 2, include: ['user'] };

  const first = await ctx.readPage(newest);

  const after = 'next' in first ? first.next : null;

  const read = {
    first: await ctx.readTexts(newest),
    second: await ctx.readTexts({ ...newest, after }),
    before: await ctx.readTexts({ to: 1000, include: ['user'] }),
    from: await ctx.readTexts({ from: 1000, include: ['user'] }),
  };

  expect(read).toStrictEqual({
    first: [
      ['user', 'figs'],
      ['user', 'pears'],
    ],
    second: [['user', 'plums']],
    before: [['user', 'plums']],
    from: [
      ['user', 'pears'],
      ['user', 'figs'],
    ],
  });
});

test('it finds the messages of some days that hold every word, newest first', async () => {
  const ctx = await setupTest();

  await ctx.say('birthday cake for the party');

  ctx.clock.advance(10 * 86_400_000);

  await ctx.say('cake tins');
  await ctx.say('lemon birthday cake');

  ctx.clock.advance(10 * 86_400_000);

  await ctx.say('no more birthday cake');

  const found = await ctx.readTexts({ query: 'CAKE birthday', to: 15 * 86_400_000 });

  expect(found).toStrictEqual([
    ['user', 'lemon birthday cake'],
    ['user', 'birthday cake for the party'],
  ]);
});

test('it pages through what a search found without a repeat', async () => {
  const ctx = await setupTest();

  await ctx.say('plum cake');
  await ctx.say('pear cake');
  await ctx.say('fig cake');

  const first = await ctx.readPage({ query: 'cake', limit: 2 });

  const after = 'next' in first ? first.next : null;

  const read = await ctx.readTexts({ query: 'cake', limit: 2, after });

  expect(read).toStrictEqual([['user', 'plum cake']]);
});

test('it pages newest first through a word that hundreds of messages hold', async () => {
  const ctx = await setupTest();

  await ctx.tellAll(Array.from({ length: 600 }, (_, index) => `plum ${String(index)}`));

  const first = await ctx.readPage({ query: 'plum', include: ['others'], limit: 2 });

  const after = 'next' in first ? first.next : null;

  const read = [
    await ctx.readTexts({ query: 'plum', include: ['others'], limit: 2 }),
    await ctx.readTexts({ query: 'plum', include: ['others'], limit: 2, after }),
  ];

  expect(read).toStrictEqual([
    [
      ['others', 'plum 599'],
      ['others', 'plum 598'],
    ],
    [
      ['others', 'plum 597'],
      ['others', 'plum 596'],
    ],
  ]);
});

test('it finds a message by its meaning when no word matches', async () => {
  const ctx = await setupTest();

  await ctx.say('we looked at the apartment');
  await ctx.say('cake tins');
  await ctx.encode();

  const read = await ctx.readTexts({ about: 'moving flat' });

  expect(read).toStrictEqual([['user', 'we looked at the apartment']]);
});

test('it refuses a thread that does not exist', async () => {
  const ctx = await setupTest();
  const read = await ctx.readPage({ thread: 'nowhere' });

  expect(read).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-thread' } });
});

test('it reads the whole record of a job that has ended, from another thread, with who sent each', async () => {
  const ctx = await setupTest();
  const id = await ctx.startJob('beans', 'plant the beans');

  await ctx.tell(id, { text: 'Planting them now' }, 'home');
  await ctx.endJob(id);

  const read = await ctx.readPage({ thread: id, include: ['assistant', 'others'] });

  expect(read).toStrictEqual({
    entries: [
      {
        messageID: expect.any(String),
        who: 'others',
        from: { feature: 'desk' },
        text: 'plant the beans',
        isCut: false,
      },
      {
        messageID: expect.any(String),
        who: 'others',
        from: { thread: 'home' },
        text: 'Planting them now',
        isCut: false,
      },
    ],
    next: null,
  });
});

test('it finds what the thread said as assistant, and leaves out others unless asked', async () => {
  const ctx = await setupTest();

  ctx.answers['the user: the bus times'] = { text: 'The bus leaves at noon' };

  await ctx.say('the bus times');
  await ctx.tell('home', { text: 'the bus is late' });

  const read = [
    await ctx.readTexts({ query: 'bus' }),
    await ctx.readTexts({ query: 'bus', include: ['others'] }),
  ];

  expect(read).toStrictEqual([
    [
      ['assistant', 'The bus leaves at noon'],
      ['user', 'the bus times'],
    ],
    [['others', 'the bus is late']],
  ]);
});

test('it keeps "before" apart from "after", since every word counts', async () => {
  const ctx = await setupTest();

  await ctx.say('book the table before dawn');
  await ctx.say('book the table after dawn');

  const read = await ctx.readTexts({ query: 'book before dawn' });

  expect(read).toStrictEqual([['user', 'book the table before dawn']]);
});

test('it finds nothing for a search of only a name that nearly every message holds', async () => {
  const ctx = await setupTest();

  await ctx.say('Wren asked about the cake');

  const read = await ctx.readTexts({ query: 'wren' });

  expect(read).toStrictEqual([]);
});

test('it gives no words for a typed message, even one whose value has a text field', async () => {
  const ctx = await setupTest();

  await ctx.sendMemo('the gate code');
  await ctx.encode();

  const read = {
    found: await ctx.readTexts({ query: 'gate' }),
    listed: await ctx.readTexts({ include: ['user', 'assistant', 'others'] }),
    encoded: ctx.readEncoded(),
  };

  expect(read).toStrictEqual({ found: [], listed: [], encoded: [] });
});

test('it refuses a search by meaning before the encoder is ready', async () => {
  const ctx = await setupTest();

  await ctx.say('we looked at the apartment');

  const read = await ctx.readPage({ about: 'moving flat' });

  expect(read).toMatchObject({ kind: 'refused', refusal: { kind: 'meaning-not-ready' } });
});

test.each([
  ['query and about together', { query: 'cake', about: 'baking' }],
  ['an order with a search', { query: 'cake', order: 'newest' }],
  ['a cursor from another kind of read', { query: 'cake', after: '12' }],
  ['a message with other fields', { message: 'one', query: 'cake' }],
])('it refuses %s', async (_name, input) => {
  const ctx = await setupTest();
  const read = await ctx.readPage(input);

  expect(read).toMatchObject({ kind: 'invalid' });
});

test('it refuses a message that does not exist', async () => {
  const ctx = await setupTest();
  const read = await ctx.readPage({ message: 'nothing' });

  expect(read).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-message' } });
});

test('it cuts a long message in a list, and reads it whole in pages by its ID', async () => {
  const ctx = await setupTest();

  await ctx.tell('home', { text: 'a'.repeat(25_000) });

  const listed = await ctx.readPage({ include: ['others'] });

  const messageID = 'entries' in listed ? (listed.entries[0]?.messageID ?? '') : '';

  const first = await ctx.readPage({ message: messageID });

  const after = 'next' in first ? first.next : null;

  const second = await ctx.readPage({ message: messageID, ...(after === null ? {} : { after }) });

  const read = [listed, first, second].map((page) =>
    'entries' in page
      ? [page.entries.map((entry) => [entry.text?.length, entry.isCut]), page.next]
      : page,
  );

  expect(read).toStrictEqual([
    [[[2000, true]], null],
    [[[20_000, true]], 'm20000'],
    [[[5000, false]], null],
  ]);
});

test('it marks the pasted part of what the user wrote, counted from the text shown', async () => {
  const ctx = await setupTest();

  await ctx.tell('home', {
    text: `${'b'.repeat(1990)} pasted words here`,
    pasted: [{ start: 1991, end: 2008, source: 'pasted' }],
  });

  const listed = await ctx.readPage({ include: ['others'] });

  const messageID = 'entries' in listed ? (listed.entries[0]?.messageID ?? '') : '';

  const whole = await ctx.readPage({ message: messageID });

  const read = [listed, whole].map((page) =>
    'entries' in page ? page.entries.map((entry) => entry.pasted) : page,
  );

  expect(read).toStrictEqual([
    [[{ start: 1991, end: 2000, source: 'pasted' }]],
    [[{ start: 1991, end: 2008, source: 'pasted' }]],
  ]);
});

test('it refuses threads.read to a run narrowed without it', async () => {
  const ctx = await setupTest();

  ctx.answers['the user: what did I say'] = {
    text: 'Looking',
    calls: [{ id: 'call-1', operation: 'threads.read', input: {} }],
  };

  await ctx.beginHome(['jobs.note']);
  await ctx.say('what did I say');

  const transcript = await ctx.readTranscript();

  expect(transcript).toContain('threads.read: {"kind":"unreachable"}');
});
