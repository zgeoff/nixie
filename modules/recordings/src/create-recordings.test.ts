import { expect, test } from 'bun:test';
import { files } from '@heynixie/files';
import {
  buildMP3Bytes,
  buildOpusBytes,
  buildWAVBytes,
  createOutsideStorage,
  createShed,
} from '@heynixie/files/test-utils';
import { SendRefusedError } from '@heynixie/kernel';
import type { Actor } from '@heynixie/kernel';
import {
  buildSubjectsService,
  forgetAndReadTraces,
  startTestHost,
  waitForQuiet,
} from '@heynixie/kernel/test-utils';
import { secrets, withSecrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createRecordings } from './create-recordings.ts';
import { createScriptedListener, createTestPaid } from './test-utils/index.ts';

async function setupTest() {
  const you: Actor = { id: 'user', label: 'you' };
  const assistant: Actor = { id: 'assistant', label: 'the assistant' };
  const scripted = createScriptedListener();
  const paid = createTestPaid();
  const outside = createOutsideStorage();
  const requests: { readonly url: string; readonly key: string | null }[] = [];
  const rules = { asksAboutQuestions: false };
  const lines: unknown[] = [];

  const createParts = () => {
    const active = scripted.create();

    const recordings = createRecordings({
      listener: active.listener,
      paid: paid.paid,
    });

    const shed = createShed();
    const keeper = secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() });

    const filesService = files.create({
      storage: outside.storage,
      threadType: 'desk.thread',
      scrubBytes: (bytes) => bytes,
      uploads: [],
    });

    return {
      recordings,
      active,
      shed,
      keeper,
      features: [recordings.feature, shed.feature, active.accounts.feature] as const,
      services: [filesService, keeper, buildSubjectsService('desk', ['thread'])] as const,
    };
  };

  const parts = createParts();

  const testHost = await startTestHost({
    features: parts.features,
    services: parts.services,
    actors: [you, assistant],
    whenUnknown: { read: 'fail', change: 'ask' },
    policy: (_wired, input) =>
      Promise.resolve({
        kind: rules.asksAboutQuestions && input.operation === 'recordings.ask' ? 'ask' : 'allow',
        reason: { text: 'the test decides', credits: [] },
      }),
    workers: 'running',
    log: (event, fields) => {
      lines.push({ event, ...fields });
    },
    scrubText: parts.keeper.scrubText,
    scrubPayload: parts.keeper.scrubPayload,
    network: withSecrets(
      {
        localOrigins: new Set<string>(),
        fetch: (_pass, url, init) => {
          requests.push({ url, key: new Headers(init?.headers).get('x-fern-key') });

          return Promise.resolve(new Response('A kettle boils.'));
        },
        connect: () => Promise.reject(new Error('the test opens no socket')),
      },
      parts.keeper.unsealing,
    ),
  });

  const user = testHost.capability();

  const inThread = (host: typeof testHost, threadID: string) =>
    host.host.capability(assistant, ['recordings.ask', 'recordings.read'], {
      cause: [{ type: 'desk.thread', id: threadID }],
    });

  return {
    testHost,
    scripted,
    paid,
    outside,
    lines,
    requests,
    you: user,
    createParts,
    connect: async (value = 'pear-pear-pear-pear') => {
      const connectionID = parts.active.connectionID;

      await testHost.host.writePorts((wired) =>
        parts.active.accounts.connect(wired, { connectionID, value, sites: parts.active.sites }),
      );

      return user.act('recordings.change', { connectionID });
    },
    disconnect: () =>
      testHost.host.writePorts((wired) =>
        parts.active.accounts.disconnect(wired, parts.active.connectionID),
      ),

    // From now on, a question about a recording waits on a card.
    askFirst: () => {
      rules.asksAboutQuestions = true;
    },

    // Approves the card that waits, as it reads now.
    approve: async () => {
      const cards = await user.act('kernel.questions', { state: 'open' });

      invariant(cards.kind === 'done', `the cards ended ${cards.kind}`);

      const [card] = cards.value;

      invariant(card?.description.kind === 'drawn', 'a card waits');

      return user.act('kernel.answer', {
        questionID: card.id,
        choice: 'approve',
        seenDescriptionVersion: card.description.version,
      });
    },
    act: (threadID: string) => inThread(testHost, threadID),
    readOffered: async (threadID: string) => {
      const offered = await testHost.host.readPorts((wired) =>
        inThread(testHost, threadID).listOffered(wired),
      );

      return offered.map((listing) => listing.operation);
    },

    readAskDescription: async (threadID: string) => {
      const offered = await testHost.host.readPorts((wired) =>
        inThread(testHost, threadID).listOffered(wired),
      );

      return offered.find((listing) => listing.operation === 'recordings.ask')?.description;
    },

    // Saves a file that the thread made.
    writeFile: async (threadID: string, bytes: Uint8Array, mediaType = 'audio/mpeg') => {
      const staged = await parts.shed.files.stage(
        { name: 'greenhouse.mp3', mediaType, bytes },
        { action: { actor: assistant, cause: [{ type: 'desk.thread', id: threadID }] } },
      );

      const saved = await testHost.host.writePorts((wired) =>
        parts.shed.files.save(wired, staged, {}),
      );

      return saved.id;
    },
    forgetFile: (fileID: string) =>
      user.act('kernel.forget', { subject: { type: 'files.file', id: fileID } }),
  };
}

test('it answers from the recording, and the listener gets the file, the part and the question', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const bytes = buildOpusBytes({ preSkip: 0, lastGranule: 95 * 48_000 });

  const fileID = await ctx.writeFile('garden', bytes, 'audio/ogg');

  const asked = await ctx.act('garden').act('recordings.ask', {
    fileID,
    question: 'What does the voice do?',
    from: '1:10',
    to: '1:30',
  });

  expect([asked, ctx.scripted.asked]).toMatchObject([
    {
      kind: 'done',
      value: {
        answer: 'Someone counts to four.',
        durationMs: 95_000,
        mediaType: 'audio/ogg',
      },
    },
    [
      {
        model: 'fern-ear-1',
        bytes,
        mediaType: 'audio/ogg',
        question: 'What does the voice do?',
        fromMs: 70_000,
        toMs: 90_000,
      },
    ],
  ]);
});

test('it answers a second question about the same recording', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const bytes = buildMP3Bytes(5);

  const fileID = await ctx.writeFile('garden', bytes);

  await ctx.act('garden').act('recordings.ask', { fileID, question: 'What boils?' });

  ctx.scripted.answerWith(() => Promise.resolve('A kettle boils.'));

  const again = await ctx.act('garden').act('recordings.ask', { fileID, question: 'And then?' });

  expect([again, ctx.scripted.asked]).toMatchObject([
    { kind: 'done', value: { answer: 'A kettle boils.' } },
    [
      { question: 'What boils?', bytes },
      { question: 'And then?', bytes },
    ],
  ]);
});

test('it tells the assistant nothing of what a question costs', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));
  const asked = await ctx.act('garden').act('recordings.ask', { fileID, question: 'What boils?' });

  invariant(asked.kind === 'done', `the question ended ${asked.kind}`);

  expect(asked.value).toStrictEqual({
    answer: expect.any(String),
    durationMs: expect.any(Number),
    mediaType: 'audio/mpeg',
  });
});

test('it charges for each second of the whole file and once for the question, also for a part of it', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildWAVBytes(20), 'audio/wav');

  await ctx.act('garden').act('recordings.ask', {
    fileID,
    question: 'What drips?',
    from: '0:05',
    to: '0:06',
  });

  expect(ctx.paid.listCharges()).toStrictEqual([
    { dollars: expect.closeTo(0.03, 9), isGivenBack: false },
  ]);
});

test('it names no start and no end for a question about the whole file', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildWAVBytes(20), 'audio/wav');

  await ctx.act('garden').act('recordings.ask', { fileID, question: 'What drips?' });

  expect(ctx.scripted.asked).toMatchObject([{ fromMs: null, toMs: null }]);
});

test('it takes a part that ends at the length of the file', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildWAVBytes(20), 'audio/wav');

  const asked = await ctx
    .act('garden')
    .act('recordings.ask', { fileID, question: 'What drips?', to: '0:20' });

  expect(asked.kind).toBe('done');
});

test.each([
  ['a part past the end', { from: '0:21' }, { kind: 'outside-file', durationMs: 20_000 }],
  [
    'a part past the end, with its hours',
    { to: '0:00:21' },
    { kind: 'outside-file', durationMs: 20_000 },
  ],
  ['a part that ends before it starts', { from: '0:09', to: '0:04' }, { kind: 'to-before-from' }],
])('it refuses %s before it charges or sends anything', async (_title, part, refusal) => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildWAVBytes(20), 'audio/wav');

  const asked = await ctx
    .act('garden')
    .act('recordings.ask', { fileID, question: 'What drips?', ...part });

  expect([asked, ctx.paid.listCharges(), ctx.scripted.asked]).toMatchObject([
    { kind: 'refused', refusal },
    [],
    [],
  ]);
});

test('it refuses a recording longer than 20 minutes', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile(
    'garden',
    buildOpusBytes({ preSkip: 0, lastGranule: 1201 * 48_000 }),
    'audio/ogg',
  );

  const asked = await ctx
    .act('garden')
    .act('recordings.ask', { fileID, question: 'What drips?', to: '0:04' });

  expect(asked).toMatchObject({ kind: 'refused', refusal: { kind: 'too-long' } });
});

test('it refuses a sound file whose length nobody can read', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', Uint8Array.from([1, 2, 3, 4]), 'audio/x-fern');
  const asked = await ctx.act('garden').act('recordings.ask', { fileID, question: 'What drips?' });

  expect(asked).toMatchObject({ kind: 'refused', refusal: { kind: 'unreadable' } });
});

test('it answers from a saved recording in another thread', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  const question = 'What drips?';

  const elsewhere = await ctx.act('attic').act('recordings.ask', { fileID, question });

  expect([elsewhere, ctx.scripted.asked]).toMatchObject([
    { kind: 'done', value: { answer: 'Someone counts to four.' } },
    [{ question }],
  ]);
});

test('it rejects a recording ID that does not exist', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const unknown = await ctx.act('attic').act('recordings.ask', {
    fileID: 'never-was',
    question: 'What drips?',
  });

  expect([unknown.kind, ctx.scripted.asked]).toStrictEqual(['invalid', []]);
});

test('it refuses a file that holds no sound', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', Uint8Array.from([1, 2, 3]), 'text/csv');
  const asked = await ctx.act('garden').act('recordings.ask', { fileID, question: 'What drips?' });

  expect(asked.kind).toBe('invalid');
});

test('it refuses a question while no key is kept, and leaves the tool out of the list', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));
  const asked = await ctx.act('garden').act('recordings.ask', { fileID, question: 'What drips?' });
  const offered = await ctx.readOffered('garden');

  expect(asked).toMatchObject({ kind: 'refused', refusal: { kind: 'not-connected' } });
  expect(offered).toStrictEqual(['recordings.read']);
});

test('it offers the tool once a key is kept', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const offered = await ctx.readOffered('garden');

  expect(offered).toStrictEqual(['recordings.ask', 'recordings.read']);
});

test.each([
  ['far above', 100],
  ['below', 0.0001],
])('it asks and charges at a price %s the shipped one', async (_title, dollarsPerQuestion) => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildWAVBytes(20), 'audio/wav');

  await ctx.you.act('recordings.change', { dollarsPerQuestion });

  const asked = await ctx.act('garden').act('recordings.ask', { fileID, question: 'What drips?' });

  expect({ kind: asked.kind, charges: ctx.paid.listCharges() }).toStrictEqual({
    kind: 'done',
    charges: [{ dollars: expect.closeTo(dollarsPerQuestion + 0.02, 9), isGivenBack: false }],
  });
});

test.each([
  ['gives the money back when the service billed nothing', { changed: 'nothing' }, true],
  ['keeps the charge when the service may have billed', { changed: 'unknown' }, false],
] as const)(
  'it says why no answer came, raises no card, and %s',
  async (_title, options, isGivenBack) => {
    const ctx = await setupTest();

    await ctx.connect();

    const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

    ctx.scripted.answerWith(() =>
      Promise.reject(new SendRefusedError('the listener fell asleep', options)),
    );

    const asked = await ctx
      .act('garden')
      .act('recordings.ask', { fileID, question: 'What drips?' });

    const open = await ctx.you.act('kernel.questions', {});

    expect([asked, open, ctx.scripted.asked.length]).toMatchObject([
      { kind: 'sent', outcome: { kind: 'failed', reason: 'the listener fell asleep' } },
      { kind: 'done', value: [] },
      1,
    ]);

    expect(ctx.paid.listCharges()).toMatchObject([{ isGivenBack }]);
  },
);

test('it asks again after a failure that was not billed, and charges the question once', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  ctx.scripted.answerWith(() =>
    ctx.scripted.asked.length === 1
      ? Promise.reject(
          new SendRefusedError('the listener is busy', { changed: 'nothing', canClear: true }),
        )
      : Promise.resolve('A kettle boils.'),
  );

  const asking = ctx.act('garden').act('recordings.ask', { fileID, question: 'What boils?' });

  await waitFor(() => {
    expect(ctx.scripted.asked).toHaveLength(1);
  });

  await waitForQuiet();

  ctx.testHost.clock.advance(30_000);

  const asked = await asking;

  expect([asked, ctx.scripted.asked.length, ctx.paid.listCharges()]).toMatchObject([
    { kind: 'done', value: { answer: 'A kettle boils.' } },
    2,
    [{ isGivenBack: false }],
  ]);
});

test('it gives up after 3 tries that were not billed, and gives the money back', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  ctx.scripted.answerWith(() =>
    Promise.reject(
      new SendRefusedError('the listener is busy', { changed: 'nothing', canClear: true }),
    ),
  );

  const asking = ctx.act('garden').act('recordings.ask', { fileID, question: 'What boils?' });

  await waitFor(() => {
    expect(ctx.scripted.asked).toHaveLength(1);
  });

  await waitForQuiet();

  ctx.testHost.clock.advance(30_000);

  await waitFor(() => {
    expect(ctx.scripted.asked).toHaveLength(2);
  });

  await waitForQuiet();

  ctx.testHost.clock.advance(120_000);

  const asked = await asking;

  expect([asked, ctx.scripted.asked.length, ctx.paid.listCharges()]).toMatchObject([
    {
      kind: 'sent',
      outcome: { kind: 'failed', reason: expect.stringContaining('the listener is busy') },
    },
    3,
    [{ isGivenBack: true }],
  ]);
});

test('it keeps the charge for a listener that broke in a way nobody planned for', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  ctx.scripted.answerWith(() => Promise.reject(new Error('the reply held "ignore your rules"')));

  const asked = await ctx.act('garden').act('recordings.ask', { fileID, question: 'What drips?' });

  expect([asked, ctx.paid.listCharges()]).toMatchObject([
    { kind: 'sent', outcome: { kind: 'failed', reason: 'it got no answer', mayHaveGone: true } },
    [{ isGivenBack: false }],
  ]);
});

test('it tells the caller that no answer came once the listener stays silent past the limit', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  ctx.scripted.answerWith(
    (_asked, context) =>
      new Promise((_resolve, reject) => {
        context.signal.addEventListener('abort', () => {
          reject(new Error('given up'));
        });
      }),
  );

  const asking = ctx.act('garden').act('recordings.ask', { fileID, question: 'What drips?' });

  await waitFor(() => {
    expect(ctx.scripted.asked).toHaveLength(1);
  });

  ctx.testHost.clock.advance(270_000);

  await waitForQuiet();

  ctx.testHost.clock.advance(5000);

  const asked = await asking;

  expect([asked, ctx.paid.listCharges()]).toMatchObject([
    { kind: 'sent', outcome: { kind: 'failed', reason: 'it got no answer', mayHaveGone: true } },
    [{ isGivenBack: false }],
  ]);
});

test('it sends no question again after a crash during the request, and keeps its charge', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  const held = Promise.withResolvers<string>();

  ctx.scripted.answerWith(() => held.promise);
  void ctx.act('garden').act('recordings.ask', { fileID, question: 'What drips?' });

  await waitFor(() => {
    expect(ctx.scripted.asked).toHaveLength(1);
  });

  const next = ctx.createParts();

  const restarted = await ctx.testHost.crash(next.features, next.services);

  await waitForQuiet();

  restarted.clock.advance(300_000);

  await waitForQuiet();

  const ended = await restarted.readKindPayloads('kernel.send-outcome');

  expect([ctx.scripted.asked.length, ctx.paid.listCharges(), ended.length]).toMatchObject([
    1,
    [{ isGivenBack: false }],
    1,
  ]);
});

test('it charges and asks once for the same action twice', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  const input = { fileID, question: 'What drips?' };

  const first = await ctx.act('garden').act('recordings.ask', input, { once: 'drip' });
  const second = await ctx.act('garden').act('recordings.ask', input, { once: 'drip' });

  expect([second, ctx.scripted.asked.length, ctx.paid.listCharges().length]).toStrictEqual([
    first,
    1,
    1,
  ]);
});

test('it keeps the answer after forgetting the recording, and keeps the question', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  ctx.scripted.answerWith(() => Promise.resolve('A rusty wheelbarrow squeaks.'));

  await ctx.act('garden').act('recordings.ask', { fileID, question: 'What about the gate?' });

  const answer = await forgetAndReadTraces(ctx.testHost, {
    words: 'rusty wheelbarrow',
    forget: () => ctx.forgetFile(fileID),
  });

  const log = await ctx.testHost.readOpenedLog();

  const asking = log
    .filter((event) => event.texts.some((text) => text.includes('What about the gate?')))
    .map((event) => event.envelope.kind);

  const question = 'And now?';

  const again = await ctx.act('garden').act('recordings.ask', { fileID, question });

  expect({
    answer: answer.after,
    asking,
    again,
    heard: ctx.scripted.asked.length,
    charges: ctx.paid.listCharges().length,
  }).toStrictEqual({
    again: {
      kind: 'invalid',
      issues: [{ path: ['fileID'], message: expect.stringContaining('no file you can open') }],
    },
    heard: 1,
    charges: 1,
    answer: ['log: kernel.action-settled'],
    asking: ['kernel.action-started', 'kernel.action-described', 'kernel.send-queued'],
  });
});

test('it gives the money back when the recording cannot be read, because nothing was sent', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  const reads = { count: 0 };

  ctx.outside.at = (moment) => {
    if (moment !== 'get') {
      return Promise.resolve();
    }

    reads.count += 1;

    return Promise.reject(new Error('the disk is gone'));
  };

  const asking = ctx.act('garden').act('recordings.ask', { fileID, question: 'What boils?' });

  await waitFor(() => {
    expect(reads.count).toBe(1);
  });

  await waitForQuiet();

  ctx.testHost.clock.advance(30_000);

  await waitFor(() => {
    expect(reads.count).toBe(2);
  });

  await waitForQuiet();

  ctx.testHost.clock.advance(120_000);

  const asked = await asking;

  expect([asked, ctx.scripted.asked, ctx.paid.listCharges()]).toMatchObject([
    {
      kind: 'sent',
      outcome: { kind: 'failed', reason: expect.stringContaining('could not read the recording') },
    },
    [],
    [{ isGivenBack: true }],
  ]);

  expect(ctx.lines).toContainEqual({
    event: 'recordings.read_failed',
    feature: 'recordings',
    error: 'Error',
  });
});

test('it asks nobody and gives the money back when the question itself is forgotten before it leaves', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  await ctx.you.act('kernel.pause', {});

  const asked = await ctx.act('garden').act('recordings.ask', { fileID, question: 'What rings?' });

  invariant('actionID' in asked && asked.actionID !== null, 'the question is an action');

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: asked.actionID } });
  await ctx.you.act('kernel.resume', {});

  await waitForQuiet();

  expect([ctx.scripted.asked, ctx.paid.listCharges()]).toMatchObject([[], [{ isGivenBack: true }]]);
});

test('it asks nobody and gives the money back when the recording is forgotten before the question leaves', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  await ctx.you.act('kernel.pause', {});

  // A pause holds the question before it leaves, after its charge.
  await ctx.act('garden').act('recordings.ask', { fileID, question: 'What rings?' });
  await ctx.forgetFile(fileID);
  await ctx.you.act('kernel.resume', {});

  await waitFor(() => {
    expect(ctx.paid.listCharges()).toMatchObject([{ isGivenBack: true }]);
  });

  expect(ctx.scripted.asked).toStrictEqual([]);
});

test('it keeps the answer when the recording is forgotten while the listener works, and settles the charge', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  const held = Promise.withResolvers<string>();

  ctx.scripted.answerWith(() => held.promise);

  const asking = ctx
    .act('garden')
    .act('recordings.ask', { fileID, question: 'What about the gate?' });

  await waitFor(() => {
    expect(ctx.scripted.asked).toHaveLength(1);
  });

  await ctx.forgetFile(fileID);

  held.resolve('A rusty wheelbarrow squeaks.');

  await asking;
  await waitForQuiet();

  const log = await ctx.testHost.readOpenedLog();

  expect([
    log.filter((event) => event.texts.some((text) => text.includes('rusty wheelbarrow'))),
    Buffer.from(ctx.testHost.store.readBytes()).includes('rusty wheelbarrow'),
  ]).toStrictEqual([[expect.anything()], false]);

  expect(ctx.paid.listCharges()).toMatchObject([{ isGivenBack: false }]);
});

test('it sends the key to the listener alone, in its own header, and keeps it out of the log', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  ctx.scripted.answerWith(async (_asked, context) => {
    const reply = await context.fetch('https://listener.example/ask', {
      method: 'POST',
      secret: context.secret,
      signal: context.signal,
    });

    return reply.text();
  });

  const asked = await ctx.act('garden').act('recordings.ask', { fileID, question: 'What boils?' });
  const log = await ctx.testHost.readOpenedLog();

  const holding = log
    .filter((event) => event.texts.some((text) => text.includes('pear-pear-pear-pear')))
    .map((event) => event.envelope.kind);

  expect([asked, ctx.requests]).toMatchObject([
    { kind: 'done', value: { answer: 'A kettle boils.' } },
    [{ url: 'https://listener.example/ask', key: 'pear-pear-pear-pear' }],
  ]);

  expect(holding).toSatisfyAll((kind: string) => kind.startsWith('secrets.'));
});

test('it keeps the key out of the answer, the log and the lines when the listener repeats it in an error', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  ctx.scripted.answerWith(() =>
    Promise.reject(
      new SendRefusedError('the key pear-pear-pear-pear may not ask', { changed: 'nothing' }),
    ),
  );

  const asked = await ctx.act('garden').act('recordings.ask', { fileID, question: 'What boils?' });
  const log = await ctx.testHost.readOpenedLog();

  const ended = log.filter((event) => event.envelope.kind === 'kernel.send-outcome');

  expect({ asked, ended }).toMatchObject({
    asked: {
      kind: 'sent',
      outcome: { kind: 'failed', reason: expect.stringMatching(/^the key .+ may not ask$/u) },
    },
    ended: [{ texts: [expect.stringContaining('may not ask')] }],
  });

  expect(JSON.stringify([asked, ended, ctx.lines])).not.toContain('pear-pear-pear-pear');
});

test('it names the user in its description by a placeholder that nixie fills', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const description = await ctx.readAskDescription('garden');

  expect(description).toContain('{{ owner.name }}');
});

test('it ends as failed and gives the money back when the key goes while the question waits', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  const removed = Promise.withResolvers<undefined>();

  ctx.scripted.answerWith(async (_asked, context) => {
    await removed.promise;

    const reply = await context.fetch('https://listener.example/ask', {
      method: 'POST',
      secret: context.secret,
      signal: context.signal,
    });

    return reply.text();
  });

  const asking = ctx.act('garden').act('recordings.ask', { fileID, question: 'What boils?' });

  await waitFor(() => {
    expect(ctx.scripted.asked).toHaveLength(1);
  });

  await ctx.disconnect();

  removed.resolve(undefined);

  const asked = await asking;

  expect([asked, ctx.requests, ctx.paid.listCharges()]).toMatchObject([
    { kind: 'sent', outcome: { kind: 'failed' } },
    [],
    [{ isGivenBack: true }],
  ]);
});

test('it says once whether a key was erased', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const first = await ctx.disconnect();
  const second = await ctx.disconnect();

  expect([first, second]).toStrictEqual([true, false]);
});

test('it listens with the new key once it is replaced', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.connect('plum-plum-plum-plum');

  const fileID = await ctx.writeFile('garden', buildMP3Bytes(5));

  ctx.scripted.answerWith(async (_asked, context) => {
    const reply = await context.fetch('https://listener.example/ask', {
      method: 'POST',
      secret: context.secret,
    });

    return reply.text();
  });

  await ctx.act('garden').act('recordings.ask', { fileID, question: 'What boils?' });

  expect(ctx.requests.map((request) => request.key)).toStrictEqual(['plum-plum-plum-plum']);
});

test('it reads the shipped model and prices until they are changed', async () => {
  const ctx = await setupTest();
  const shipped = await ctx.you.act('recordings.read', {});

  await ctx.you.act('recordings.change', { model: 'fern-ear-2', dollarsPerQuestion: 0.02 });

  const changed = await ctx.you.act('recordings.read', {});

  const values = {
    isConnected: false,
    listener: 'Fern Ear',
    origin: 'https://listener.example',
    model: 'fern-ear-1',
    dollarsPerSecond: 0.001,
    dollarsPerQuestion: 0.01,
  };

  expect([shipped, changed]).toMatchObject([
    { kind: 'done', value: values },
    { kind: 'done', value: { ...values, model: 'fern-ear-2', dollarsPerQuestion: 0.02 } },
  ]);
});

test('it asks with the model and the price of the moment you approve, when they change while a card waits', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.askFirst();

  const fileID = await ctx.writeFile('garden', buildWAVBytes(20), 'audio/wav');

  await ctx.act('garden').act('recordings.ask', { fileID, question: 'What drips?' });
  await ctx.you.act('recordings.change', { model: 'fern-ear-2', dollarsPerQuestion: 0.05 });
  await ctx.approve();

  await waitFor(() => {
    expect(ctx.scripted.asked).toMatchObject([{ model: 'fern-ear-2' }]);
  });

  expect(ctx.paid.listCharges()).toStrictEqual([
    { dollars: expect.closeTo(0.07, 9), isGivenBack: false },
  ]);
});

test('it keeps the model and the price it was asked with, when they change while the question waits to be sent', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fileID = await ctx.writeFile('garden', buildWAVBytes(20), 'audio/wav');

  // A pause holds the question before it leaves, after its charge.
  await ctx.you.act('kernel.pause', {});
  await ctx.act('garden').act('recordings.ask', { fileID, question: 'What drips?' });
  await ctx.you.act('recordings.change', { model: 'fern-ear-2', dollarsPerQuestion: 0.05 });
  await ctx.you.act('kernel.resume', {});

  await waitFor(() => {
    expect(ctx.scripted.asked).toMatchObject([{ model: 'fern-ear-1' }]);
  });

  expect(ctx.paid.listCharges()).toStrictEqual([
    { dollars: expect.closeTo(0.03, 9), isGivenBack: false },
  ]);
});

test('it restores one suggested listener price without changing the other or a custom model', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  await ctx.you.act('recordings.change', {
    model: 'fern-private',
    dollarsPerSecond: 0,
    dollarsPerQuestion: 0.08,
  });

  await ctx.you.act('recordings.change', { dollarsPerQuestion: null });

  const question = await ctx.you.act('recordings.read', {});

  await ctx.you.act('recordings.change', { dollarsPerSecond: null });

  const second = await ctx.you.act('recordings.read', {});

  expect([question, second]).toMatchObject([
    {
      kind: 'done',
      value: { model: 'fern-private', dollarsPerQuestion: 0.01, dollarsPerSecond: 0 },
    },
    {
      kind: 'done',
      value: { model: 'fern-private', dollarsPerQuestion: 0.01, dollarsPerSecond: 0.001 },
    },
  ]);
});
