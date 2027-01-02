import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { createKernelPorts } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import type { EncoderSession } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { z } from 'zod';
import { buildJobs } from '../test-utils/build-jobs.ts';
import { buildDesk, buildScript } from '../test-utils/index.ts';
import { threads } from '../threads.ts';

async function setupTest() {
  const kernelPorts = createKernelPorts();
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };

  const entrySchema = z.object({
    messageID: z.string(),
    who: z.string(),
    text: z.string().nullable(),
  });

  const pageSchema = z.object({ entries: z.array(entrySchema), next: z.string().nullable() });

  // While a test holds it, each encode waits here, so the test can act inside an encode round.
  const gate: { held: Promise<void> | null; reached: () => void } = {
    held: null,
    reached: () => {},
  };

  const buildAll = () => {
    const session = buildFakeEncoderSession({
      meanings: { flat: 1, apartment: 1, garden: 3, river: 5 },
    });

    const gated: EncoderSession = {
      encode: async (texts, kind) => {
        if (gate.held !== null) {
          gate.reached();

          await gate.held;
        }

        return session.encode(texts, kind);
      },
      close: () => session.close(),
    };

    const searching = search.create({
      openKeywordIndex: buildFakeKeywordIndex,
      encoder: { id: 'fake-1', open: () => Promise.resolve(gated) },
      report: () => {},
    });

    const desk = buildDesk({ model: buildScript({}) });

    const service = threads.create({
      capability: kernelPorts.capability,
      worker: assistant.id,
      isUserMessage: (id) => id === user.id,
      operationsFor: () => ['jobs.note', 'threads.read'],
      isKindNamed: () => true,
      wakeLimit: { times: 4 },
      isRecordSearchable: true,
      scrubText: (text) => text,
    });

    return { desk, jobs: buildJobs(desk), service, session, services: [searching, service] };
  };

  const current = { parts: buildAll() };
  const listFeatures = () => [current.parts.desk.feature, current.parts.jobs.feature];

  const first = await startTestHost({
    ports: kernelPorts,
    features: listFeatures(),
    services: current.parts.services,
    actors: [user, assistant],
  });

  const running = { host: first };

  await first.write(current.parts.desk.feature, (tx) =>
    current.parts.desk.work.open(tx.wired, { id: 'home', cause: [] }),
  );

  const runEncode = async () => {
    await running.host.runWorker('search.threads-encode-search-record');
    await running.host.runWorker('search.threads-encode-search-record');
  };

  const readPage = async (input: object, threadID = 'home') => {
    const result = await running.host.host
      .capability(assistant, ['threads.read'], {
        cause: [{ type: 'threads.thread', id: threadID }],
      })
      .actByName('threads.read', input);

    return result.kind === 'done' ? pageSchema.parse(result.value) : result;
  };

  return {
    readPage,

    // The ID of a page's first message.
    pickFirstID: (page: Awaited<ReturnType<typeof readPage>>) =>
      'entries' in page ? (page.entries[0]?.messageID ?? '') : '',
    readTexts: async (input: object, threadID?: string) => {
      const page = await readPage(input, threadID);

      return 'entries' in page ? page.entries.map((entry) => [entry.who, entry.text]) : page;
    },
    say: (words: string) =>
      running.host.host
        .capability(user, ['desk.post'])
        .act('desk.post', { threadID: 'home', words }),
    startJob: async (name: string, brief: string) => {
      const started = await running.host.capability().actByName('jobs.start', { name, brief });

      return started.kind === 'done' ? z.string().parse(started.value) : JSON.stringify(started);
    },
    noteJob: (job: string, words: string) =>
      running.host.host
        .capability(assistant, ['jobs.note'], { cause: [{ type: 'threads.thread', id: job }] })
        .act('jobs.note', { job, words }),
    holdThread: (id: string) =>
      running.host.write(current.parts.service.owner, (tx) =>
        tx.hold({ type: 'threads.thread', id }, 'the user is away'),
      ),
    holdJob: (id: string) =>
      running.host.write(current.parts.jobs.feature, (tx) =>
        tx.hold({ type: 'jobs.job', id }, 'the user is away'),
      ),
    readActivity: async (query: string) => {
      const page = await running.host.host
        .capability(assistant, ['kernel.activity'])
        .act('kernel.activity', { query });

      return page.kind === 'done' ? page.value.records.map((record) => record.operation) : page;
    },
    encode: runEncode,

    // What this host's encoder encoded, queries included.
    readEncoded: () => current.parts.session.encoded.map((one) => one.text),

    // Starts an encode round that waits inside the encoder until the test lets it finish.
    startHeldEncode: () => {
      const release = Promise.withResolvers<void>();
      const reached = Promise.withResolvers<void>();

      gate.held = release.promise;

      gate.reached = () => {
        reached.resolve();
      };

      const round = runEncode();

      return {
        reached: reached.promise,
        finish: async () => {
          gate.held = null;

          release.resolve();

          await round;
        },
      };
    },
    forgetMessage: (messageID: string) =>
      running.host.write(current.parts.desk.feature, (tx) =>
        current.parts.desk.work.forgetMessage(tx.wired, 'home', messageID),
      ),
    forgetJob: (id: string) =>
      running.host.write(current.parts.jobs.feature, (tx) => tx.forget({ type: 'jobs.job', id })),
    markTablesStale: () => seedStaleProjections(running.host.store),
    restart: async () => {
      current.parts = buildAll();

      running.host = await running.host.restart(listFeatures(), current.parts.services);
    },
  };
}

test('it finds a forgotten message by neither its words nor its meaning, and shows its place', async () => {
  const ctx = await setupTest();

  await ctx.say('we looked at the apartment');
  await ctx.encode();

  const found = [
    await ctx.readTexts({ query: 'apartment' }),
    await ctx.readTexts({ about: 'moving flat' }),
  ];

  const page = await ctx.readPage({ query: 'apartment' });

  await ctx.forgetMessage(ctx.pickFirstID(page));

  const read = [
    await ctx.readTexts({ query: 'apartment' }),
    await ctx.readTexts({ about: 'moving flat' }),
    await ctx.readTexts({}),
  ];

  expect({ found, read }).toStrictEqual({
    found: [[['user', 'we looked at the apartment']], [['user', 'we looked at the apartment']]],
    read: [[], [], [['user', null]]],
  });
});

test('it pages on from a cursor taken before its own message was forgotten', async () => {
  const ctx = await setupTest();

  await ctx.say('plum cake');
  await ctx.say('pear cake');
  await ctx.say('fig cake');

  const found = await ctx.readPage({ query: 'cake', limit: 1 });
  const plain = await ctx.readPage({ limit: 1 });

  const foundAfter = 'next' in found ? found.next : null;
  const plainAfter = 'next' in plain ? plain.next : null;

  await ctx.forgetMessage(ctx.pickFirstID(found));
  await ctx.forgetMessage(ctx.pickFirstID(plain));

  const read = [
    await ctx.readTexts({ query: 'cake', after: foundAfter }),
    await ctx.readTexts({ after: plainAfter }),
  ];

  expect(read).toStrictEqual([
    [['user', 'pear cake']],
    [
      ['user', 'pear cake'],
      ['user', null],
    ],
  ]);
});

test('it lists the delivered message under others after its source is forgotten', async () => {
  const ctx = await setupTest();
  const id = await ctx.startJob('move', 'find a flat near the park');

  await ctx.encode();
  await ctx.forgetJob(id);

  const read = [
    await ctx.readTexts({ query: 'flat' }, id),
    await ctx.readTexts({ about: 'apartment' }, id),
    await ctx.readTexts({ include: ['others'] }, id),
  ];

  expect(read).toStrictEqual([[], [], [['others', 'find a flat near the park']]]);
});

test('it ranks the messages that match about best first, with a cursor that survives a forget', async () => {
  const ctx = await setupTest();

  await ctx.say('an apartment with a garden by the river');
  await ctx.say('the flat');
  await ctx.say('a flat with a garden');
  await ctx.encode();

  const first = await ctx.readPage({ about: 'apartment', limit: 1 });

  const after = 'next' in first ? first.next : null;

  await ctx.forgetMessage(ctx.pickFirstID(first));

  const read = [
    await ctx.readTexts({ about: 'apartment', limit: 1 }),
    await ctx.readTexts({ about: 'apartment', after }),
  ];

  expect(read).toStrictEqual([
    [['user', 'a flat with a garden']],
    [
      ['user', 'a flat with a garden'],
      ['user', 'an apartment with a garden by the river'],
    ],
  ]);
});

test('it reads a forgotten message whole with no text', async () => {
  const ctx = await setupTest();

  await ctx.say('we looked at the apartment');

  const page = await ctx.readPage({});

  await ctx.forgetMessage(ctx.pickFirstID(page));

  const read = await ctx.readTexts({ messageID: ctx.pickFirstID(page) });

  expect(read).toStrictEqual([['user', null]]);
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

test('it finds a forgotten message by neither words nor meaning after a restart that encodes nothing', async () => {
  const ctx = await setupTest();

  await ctx.say('we looked at the apartment');
  await ctx.say('a flat with a garden');
  await ctx.encode();

  const page = await ctx.readPage({ query: 'apartment' });

  await ctx.forgetMessage(ctx.pickFirstID(page));
  await ctx.restart();
  await ctx.encode();

  const read = {
    words: await ctx.readTexts({ query: 'apartment' }),
    meaning: await ctx.readTexts({ about: 'moving apartment' }),
    plain: await ctx.readTexts({}),
    encoded: ctx.readEncoded(),
  };

  expect(read).toStrictEqual({
    words: [],
    meaning: [['user', 'a flat with a garden']],
    plain: [
      ['user', null],
      ['user', 'a flat with a garden'],
    ],
    encoded: ['moving apartment'],
  });
});

test('it finds a forgotten message by neither words nor meaning after a rebuild of the tables', async () => {
  const ctx = await setupTest();

  await ctx.say('we looked at the apartment');
  await ctx.encode();

  const page = await ctx.readPage({ query: 'apartment' });

  await ctx.forgetMessage(ctx.pickFirstID(page));
  await ctx.markTablesStale();
  await ctx.restart();
  await ctx.encode();

  const read = [
    await ctx.readTexts({ query: 'apartment' }),
    await ctx.readTexts({ about: 'moving flat' }),
    await ctx.readTexts({}),
  ];

  expect(read).toStrictEqual([[], [], [['user', null]]]);
});

test('it finds by neither words nor meaning a message forgotten before the encode round', async () => {
  const ctx = await setupTest();

  await ctx.say('we looked at the apartment');
  await ctx.say('a flat with a garden');

  const page = await ctx.readPage({ query: 'apartment' });

  await ctx.forgetMessage(ctx.pickFirstID(page));
  await ctx.encode();

  const read = [
    await ctx.readTexts({ query: 'apartment' }),
    await ctx.readTexts({ about: 'moving apartment' }),
  ];

  expect(read).toStrictEqual([[], [['user', 'a flat with a garden']]]);
});

test('it finds by neither words nor meaning a message forgotten during the encode round', async () => {
  const ctx = await setupTest();

  await ctx.say('we looked at the apartment');
  await ctx.say('a flat with a garden');

  const page = await ctx.readPage({ query: 'apartment' });

  const round = ctx.startHeldEncode();

  await round.reached;

  await ctx.forgetMessage(ctx.pickFirstID(page));
  await round.finish();

  const read = [
    await ctx.readTexts({ query: 'apartment' }),
    await ctx.readTexts({ about: 'moving apartment' }),
  ];

  expect(read).toStrictEqual([[], [['user', 'a flat with a garden']]]);
});

test.each([
  ['its thread is paused', 'thread'],
  ['its cause is paused', 'job'],
])(
  'it finds a message whose %s, as the activity search finds the action with its words',
  async (_name, held) => {
    const ctx = await setupTest();
    const id = await ctx.startJob('move', 'find a flat near the park');

    await ctx.noteJob(id, 'find a flat near the park');

    await (held === 'thread' ? ctx.holdThread(id) : ctx.holdJob(id));

    const activity = await ctx.readActivity('park');
    const record = await ctx.readTexts({ query: 'park', include: ['others'] }, id);

    expect({ activity, record }).toStrictEqual({
      activity: ['jobs.note'],
      record: [['others', 'find a flat near the park']],
    });
  },
);

test('it still finds the message and the action after their source is forgotten', async () => {
  const ctx = await setupTest();
  const id = await ctx.startJob('move', 'find a flat near the park');

  await ctx.noteJob(id, 'find a flat near the park');
  await ctx.forgetJob(id);

  const activity = await ctx.readActivity('park');
  const record = await ctx.readTexts({ query: 'park', include: ['others'] }, id);

  expect({ activity, record }).toStrictEqual({
    activity: ['jobs.note'],
    record: [expect.anything()],
  });
});
