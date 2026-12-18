import { expect, onTestFinished, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createSearch } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { z } from 'zod';
import { THREADS_SEARCH_OWNER } from '../record/threads-search-owner.ts';
import { buildScript } from '../test-utils/build-script.ts';
import { buildDesk, buildYard } from '../test-utils/index.ts';
import { threads } from '../threads.ts';

async function setupTest() {
  const entrySchema = z.object({
    messageID: z.string(),
    who: z.string(),
    atMs: z.number(),
    text: z.string().nullable(),
  });

  const pageSchema = z.object({ entries: z.array(entrySchema), next: z.string().nullable() });
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };
  const startInput = z.object({ name: z.string(), brief: z.string() });

  const buildAll = () => {
    const session = buildFakeEncoderSession({ meanings: { flat: 1, apartment: 1, cake: 2 } });

    const search = createSearch({
      owners: [THREADS_SEARCH_OWNER],
      openKeywordIndex: buildFakeKeywordIndex,
      encoder: { id: 'fake-1', open: () => Promise.resolve(session) },
      report: () => {},
    });

    onTestFinished(() => search.close());

    const desk = buildDesk({
      model: buildScript({
        'heard: plant the beans': {
          text: 'Planting them now',
          calls: [{ id: 'call-1', operation: 'yard.plant', input: { seed: 'beans' } }],
        },
        'yard.plant: {"kind":"done","value":"planted beans"}': { text: 'The beans are in' },
        'the user: when is the party': { text: 'The party is on the ninth' },
      }),
    });

    const yard = buildYard({
      dig: () => Promise.resolve(''),
      fetch: () => Promise.resolve(''),
    });

    const service = threads({
      actorID: assistant.id,
      userID: user.id,
      operationsFor: () => ['yard.plant', 'threads.read'],
      exchange: { limit: 4, tells: 'home' },
      search: search.for(THREADS_SEARCH_OWNER.owner),
    });

    const kit = defineFeature<object>()({
      name: 'jobs',
      subjects: { job: { shortIDPrefix: 'j' } },
      migrations: [],
    });

    // Starts a thread of its own for one piece of work, as tasks do.
    const jobs = kit.feature({
      operations: {
        'jobs.start': kit.operation({
          description: 'Starts a job.',
          input: startInput,
          output: z.string(),
          impact: () => impact,
          describe: (input) => ({ sentence: `Start the job ${input.name}`, fields: [] }),
          apply: async (tx, input) => {
            const job = tx.newSubject('jobs.job');

            await tx.append({ kind: 'jobs.started', subject: job, payload: { name: input.name } });
            await desk.work.open(tx.wired, { id: job.id, name: input.name, cause: [job] });

            await desk.threads.deliver(tx.wired, job.id, 'text', {
              key: 'brief',
              value: { text: input.brief, files: [] },
              copies: [],
              wake: true,
            });

            return done(job.id);
          },
        }),
      },
      projections: [
        kit.projection({
          name: 'jobs',
          version: '1',
          kinds: ['jobs.started'],
          reset: async () => {},
          apply: async () => {},
          forget: async () => {},
        }),
      ],
    });

    return { desk, yard, jobs, service };
  };

  const current = { parts: buildAll() };

  const first = await startTestHost({
    features: [current.parts.desk.feature, current.parts.yard, current.parts.jobs],
    services: [current.parts.service],
    actors: [user, assistant],
    startMs: 0,
  });

  const running = { host: first };

  const readOwner = () => {
    const owner = current.parts.service.owner;

    if (owner === undefined) {
      throw new Error('the threads service has an owner');
    }

    return owner;
  };

  await first.write(current.parts.desk.feature, (tx) =>
    current.parts.desk.work.open(tx.wired, { id: 'home', name: 'home', cause: [] }),
  );

  const read = async (input: object, threadID = 'home') => {
    const result = await running.host.host
      .capabilityAllExcept(assistant, [], {
        cause: [{ type: 'threads.thread', id: threadID }],
      })
      .actUnchecked('threads.read', input);

    return 'value' in result ? pageSchema.parse(result.value) : result;
  };

  return {
    clock: first.clock,

    // A message from the user, and the thread's answer to it.
    say: async (words: string) => {
      await running.host.host
        .capability(user, ['desk.post'])
        .act('desk.post', { threadID: 'home', words });

      await running.host.runWorker('threads.desk-1');
    },
    startJob: async (name: string, brief: string) => {
      const started = await running.host.capability().actUnchecked('jobs.start', { name, brief });

      const id = 'value' in started ? z.string().parse(started.value) : '';

      await running.host.runWorker('threads.desk-1');

      return id;
    },
    endJob: (id: string) =>
      running.host.write(current.parts.desk.feature, async (tx) => {
        await current.parts.desk.begin(tx.wired, id, 'run-1');
        await current.parts.desk.work.finish(tx.wired, id, { leave: 'ended' });
      }),
    encode: async () => {
      await running.host.runWorker('threads.encode-search');
      await running.host.runWorker('threads.encode-search');
    },
    forget: (messageID: string) =>
      running.host.write(readOwner(), async (tx) => {
        await tx.forget({ type: 'threads.message', id: messageID });
      }),
    readPage: read,
    readTexts: async (input: object, threadID?: string) => {
      const page = await read(input, threadID);

      return 'entries' in page ? page.entries.map((entry) => [entry.who, entry.text]) : page;
    },
    readAccounts: async (id: string) => {
      const page = await running.host
        .capability()
        .act('kernel.activity', { about: { type: 'jobs.job', id } });

      return page.kind === 'done'
        ? page.value.records.map((record) => [record.actorID, record.account?.sentence])
        : [];
    },
    restart: async () => {
      current.parts = buildAll();

      running.host = await running.host.restart(
        [current.parts.desk.feature, current.parts.yard, current.parts.jobs],
        [current.parts.service],
      );
    },
  };
}

test('it reads what the user and the thread said, oldest first', async () => {
  const ctx = await setupTest();

  await ctx.say('when is the party');

  const read = await ctx.readTexts({});

  expect(read).toStrictEqual([
    ['user', 'when is the party'],
    ['assistant', 'The party is on the ninth'],
  ]);
});

test('it finds the messages of some days that hold every word, newest first', async () => {
  const ctx = await setupTest();

  await ctx.say('birthday cake for Wren');

  ctx.clock.advance(10 * 86_400_000);

  await ctx.say('cake tins');
  await ctx.say('lemon birthday cake');

  ctx.clock.advance(10 * 86_400_000);

  await ctx.say('no more birthday cake');

  const found = await ctx.readTexts({ query: 'cake birthday', to: 15 * 86_400_000 });

  expect(found).toStrictEqual([
    ['user', 'lemon birthday cake'],
    ['user', 'birthday cake for Wren'],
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

test('it finds a message by its meaning when no word matches', async () => {
  const ctx = await setupTest();

  await ctx.say('we looked at the apartment');
  await ctx.say('cake tins');
  await ctx.encode();

  const read = await ctx.readTexts({ about: 'moving flat' });

  expect(read).toStrictEqual([['user', 'we looked at the apartment']]);
});

test('it finds a forgotten message by neither its words nor its meaning, and shows its place', async () => {
  const ctx = await setupTest();

  await ctx.say('we looked at the apartment');
  await ctx.encode();

  const page = await ctx.readPage({ query: 'apartment' });

  const messageID = 'entries' in page ? (page.entries[0]?.messageID ?? '') : '';

  await ctx.forget(messageID);

  const read = [
    await ctx.readTexts({ query: 'apartment' }),
    await ctx.readTexts({ about: 'moving flat' }),
    await ctx.readTexts({ include: ['user'] }),
  ];

  expect(read).toStrictEqual([[], [], [['user', null]]]);
});

test('it finds the same messages by words and meaning after a restart', async () => {
  const ctx = await setupTest();

  await ctx.say('we looked at the apartment');
  await ctx.encode();
  await ctx.restart();
  await ctx.encode();

  const read = [
    await ctx.readTexts({ query: 'apartment' }),
    await ctx.readTexts({ about: 'moving flat' }),
  ];

  expect(read).toStrictEqual([
    [['user', 'we looked at the apartment']],
    [['user', 'we looked at the apartment']],
  ]);
});

test('it reads the whole record of a job that has ended, from another thread', async () => {
  const ctx = await setupTest();
  const id = await ctx.startJob('beans', 'plant the beans');

  await ctx.endJob(id);

  const read = await ctx.readTexts({ thread: id, include: ['assistant', 'others'] });

  expect(read).toStrictEqual([
    ['others', 'plant the beans'],
    ['assistant', 'Planting them now'],
    ['assistant', 'The beans are in'],
  ]);
});

test('it tells what was done for a job, and which action began it', async () => {
  const ctx = await setupTest();
  const id = await ctx.startJob('beans', 'plant the beans');
  const read = await ctx.readAccounts(id);

  expect(read).toStrictEqual([
    ['user', 'Start the job beans'],
    ['assistant', 'Plant beans'],
  ]);
});

test('it refuses a thread that does not exist', async () => {
  const ctx = await setupTest();
  const read = await ctx.readPage({ thread: 'nowhere' });

  expect(read).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'unknown-thread' },
  });
});
