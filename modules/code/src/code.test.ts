import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import {
  seedDamagedAttachment,
  seedErasedFlag,
  seedLostAttachment,
  seedStaleProjections,
} from '@heynixie/events/test-utils';
import { defineFeature } from '@heynixie/kernel';
import type { Scope } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { runner, threads } from '@heynixie/threads';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { code } from './code.ts';
import { buildFakeCodeSandboxes } from './test-utils/build-fake-code-sandboxes.ts';
import { runFakeLines } from './test-utils/run-fake-lines.ts';

interface HostScope extends Scope {
  readonly name: 'host';
  readonly tables: object;
  readonly subjects: never;
}

async function setupTest() {
  const reach = ['code.run', 'code.send-file'] as const;
  const fake = buildFakeCodeSandboxes(runFakeLines);

  const feature = code({
    sandboxes: fake.sandboxes,
    image: 'code-test',
    clock: {
      now: () => Date.now(),
      sleep: (_durationMs, signal) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            resolve();
          });
        }),
    },
    homeThreadID: 'conversation',
  });

  const service = threads({
    actorID: 'assistant',
    userID: 'owner',
    operationsFor: () => [...reach],
    exchange: { limit: 4, tells: 'conversation' },
  });

  // Owns the thread that a sent file reaches, and runs no step.
  const hosting = defineFeature<object>()({
    name: 'host',
    subjects: {},
    migrations: [],
    uses: { home: runner<HostScope>({ slots: 0, step: () => Promise.resolve() }) },
  });

  const host = hosting.feature({ operations: {} });

  const testHost = await startTestHost({
    services: [service],
    features: [feature, host],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'assistant', label: 'Assistant' },
    ],
  });

  const assistant = { id: 'assistant', label: 'Assistant' };

  await testHost.write(host, (tx) =>
    hosting.uses.home.open(tx.wired, { id: 'conversation', name: 'Home', cause: [] }),
  );

  const inThread = (threadID: string) =>
    testHost.host.capability(assistant, [...reach], {
      cause: [{ type: 'threads.thread', id: threadID }],
    });

  return {
    fake,
    readDelivered: () =>
      testHost.read(host, async (tx) => {
        const heard = await hosting.uses.home.readRecord(tx.wired, 'conversation', { limit: 10 });

        return heard.map((message) => ({ type: message.type, value: message.value }));
      }),
    owner: testHost.host.capability({ id: 'owner', label: 'Owner' }, [
      'code.read-file',
      'code.forget',
    ]),
    conversation: inThread('conversation'),
    task: (taskID: string) => inThread(`tasks/${taskID}`),
    conversationThenTask: (taskID: string) =>
      testHost.host.capability(assistant, [...reach], {
        cause: [
          { type: 'threads.thread', id: 'conversation' },
          { type: 'threads.thread', id: `tasks/${taskID}` },
        ],
      }),
    writeRun: async (path: string, text: string, taskID?: string) => {
      const caller = taskID === undefined ? inThread('conversation') : inThread(`tasks/${taskID}`);

      const result = await caller.act('code.run', {
        language: 'bash',
        program: `write ${path} ${text}`,
      });

      invariant(result.kind === 'done' && result.value.kind === 'ran', 'the run wrote a file');

      const [written] = result.value.files;

      invariant(written !== undefined, 'the run wrote one file');

      return { run: result.value.run, file: written.file };
    },
    writeFile: async (path: string, text: string, taskID?: string) => {
      const caller = taskID === undefined ? inThread('conversation') : inThread(`tasks/${taskID}`);

      const result = await caller.act('code.run', {
        language: 'bash',
        program: `write ${path} ${text}`,
      });

      invariant(result.kind === 'done' && result.value.kind === 'ran', 'the run wrote a file');

      const [written] = result.value.files;

      invariant(written !== undefined, 'the run wrote one file');

      return written.file;
    },
    damageFile: (file: string) => seedDamagedAttachment(testHost.store, file),
    eraseFile: async (file: string) => {
      const written = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', 'code.file-written')
          .where('subject_id', '=', file)
          .executeTakeFirstOrThrow(),
      );

      await seedLostAttachment(testHost.store, file);
      await seedErasedFlag(testHost.store, written.event_id);
    },
    rebuildForOwner: async () => {
      await seedStaleProjections(testHost.store);

      const restarted = await testHost.restart();

      return restarted.host.capability({ id: 'owner', label: 'Owner' }, [
        'code.read-file',
        'code.forget',
      ]);
    },
    readStoreText: () => Buffer.from(testHost.store.readBytes()).toString('latin1'),
  };
}

test('it runs a program, returns what it printed, and stores each file it wrote sealed', async () => {
  const ctx = await setupTest();

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'echo marigold-stdout\nwrite out/harvest.csv parsnip,4',
  });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [
      { type: 'code.run', id: expect.any(String) },
      { type: 'code.file', id: expect.any(String) },
    ],
    value: {
      kind: 'ran',
      run: expect.any(String),
      exitCode: 0,
      signal: null,
      stdout: 'marigold-stdout\n',
      stderr: '',
      limit: null,
      files: [
        { file: expect.any(String), path: 'out/harvest.csv', bytes: 9, mediaType: 'text/csv' },
      ],
    },
  });

  expect(ctx.readStoreText()).not.toMatch(/marigold-stdout|parsnip,4|harvest\.csv/u);
});

test('it copies a file of an earlier run into a later run of the same thread', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/roots.csv', 'turnip,7');

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat data/roots.csv',
    files: [{ path: 'data/roots.csv', file }],
  });

  expect(result).toMatchObject({ kind: 'done', value: { kind: 'ran', stdout: 'turnip,7' } });
});

test("it refuses a task's file to the conversation and to another task", async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/a.txt', 'leek', 'weekly-harvest');

  const input = {
    language: 'bash' as const,
    program: 'cat a.txt',
    files: [{ path: 'a.txt', file }],
  };

  const results = [
    await ctx.conversation.act('code.run', input),
    await ctx.task('seed-order').act('code.run', input),
  ];

  const refused = {
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'refused', message: `No file ${file} belongs to this conversation or task.` },
  } as const;

  expect(results).toStrictEqual([refused, refused]);
});

test("it refuses the conversation's file to a task", async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/onion.txt', 'onion');

  const result = await ctx.task('weekly-harvest').act('code.run', {
    language: 'bash',
    program: 'cat onion.txt',
    files: [{ path: 'onion.txt', file }],
  });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'refused', message: `No file ${file} belongs to this conversation or task.` },
  });
});

test('it keeps a file to the task when the cause names the conversation, then the task', async () => {
  const ctx = await setupTest();

  const ran = await ctx.conversationThenTask('weekly-harvest').act('code.run', {
    language: 'bash',
    program: 'write out/garlic.txt garlic',
  });

  invariant(ran.kind === 'done' && ran.value.kind === 'ran', 'the run wrote a file');

  const [written] = ran.value.files;

  invariant(written !== undefined, 'the run wrote one file');

  const read = await ctx.owner.act('code.read-file', { file: written.file });

  expect(read).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'not-found' },
  });
});

test("it shows the conversation a task's file only once the task sends it", async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/beet.txt', 'beet', 'weekly-harvest');
  const before = await ctx.owner.act('code.read-file', { file });

  await ctx.task('weekly-harvest').act('code.send-file', { file, caption: 'The beet count' });

  const after = await ctx.owner.act('code.read-file', { file });
  const delivered = await ctx.readDelivered();

  expect({ before, after, delivered }).toStrictEqual({
    before: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'not-found' },
    },
    after: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [
        { type: 'code.file', id: file },
        { type: 'code.run', id: expect.any(String) },
      ],
      value: { kind: 'file', name: 'beet.txt', mediaType: 'text/plain', content: btoa('beet') },
    },
    delivered: [
      {
        type: 'code.sent',
        value: {
          text: 'The beet count',
          file: { file, name: 'beet.txt', bytes: 4, mediaType: 'text/plain' },
        },
      },
    ],
  });
});

test('it keeps nothing from a run whose input file was erased between its prepare and its commit', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/greens.txt', 'kale');

  ctx.fake.gate.isHeld = true;

  const running = ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat greens.txt\nwrite out/copy.txt copy',
    files: [{ path: 'greens.txt', file }],
  });

  await waitFor(() => {
    expect(ctx.fake.gate.waiting).toHaveLength(1);
  });

  await ctx.eraseFile(file);

  ctx.fake.gate.waiting[0]?.resolve();

  const result = await running;

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'refused',
      message: `The file ${file} was forgotten during the run, so nixie kept nothing from it.`,
    },
  });
});

test('it gives each run a sandbox of its own, and destroys it before it answers', async () => {
  const ctx = await setupTest();

  await ctx.conversation.act('code.run', { language: 'bash', program: 'echo 1' });
  await ctx.conversation.act('code.run', { language: 'bash', program: 'echo 2' });

  expect({ created: ctx.fake.created, destroyed: ctx.fake.destroyed }).toStrictEqual({
    created: ['fake-1', 'fake-2'],
    destroyed: ['fake-1', 'fake-2'],
  });
});

test('it refuses a third run while two are in progress, and creates no sandbox for it', async () => {
  const ctx = await setupTest();

  ctx.fake.gate.isHeld = true;

  const first = ctx.conversation.act('code.run', { language: 'bash', program: 'echo 1' });
  const second = ctx.conversation.act('code.run', { language: 'bash', program: 'echo 2' });

  await waitFor(() => {
    expect(ctx.fake.gate.waiting).toHaveLength(2);
  });

  const third = await ctx.conversation.act('code.run', { language: 'bash', program: 'echo 3' });

  ctx.fake.gate.isHeld = false;

  for (const waiting of ctx.fake.gate.waiting) {
    waiting.resolve();
  }

  await Promise.all([first, second]);

  expect({ third, specs: ctx.fake.specs.length }).toStrictEqual({
    third: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: {
        kind: 'refused',
        message:
          '2 code runs are in progress, which is the most at once. Call again when one has returned.',
      },
    },
    specs: 2,
  });
});

test('it tells the model a damaged input file is damaged, and creates no sandbox', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/radish.txt', 'radish');

  await ctx.damageFile(file);

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat radish.txt',
    files: [{ path: 'radish.txt', file }],
  });

  expect({ result, created: ctx.fake.created.length }).toStrictEqual({
    result: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: {
        kind: 'refused',
        message: `The stored copy of the file ${file} is damaged, so nixie cannot read it.`,
      },
    },
    created: 1,
  });
});

test('it answers a read of a damaged file as damaged, not as missing', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/radish.txt', 'radish');

  await ctx.damageFile(file);

  const read = await ctx.owner.act('code.read-file', { file });

  expect(read).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'damaged',
      message: `The stored copy of the file ${file} is damaged, so nixie cannot read it.`,
    },
  });
});

test('it keeps a stream past 32 KiB whole as a file, and says where in the shown text', async () => {
  const ctx = await setupTest();

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'fill 40000',
  });

  expect(result).toMatchObject({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'ran',
      stdout: expect.stringMatching(
        /^a{32768}\n\[cut at 32 KiB: the file \.stdout holds the whole stream\]$/u,
      ),
      limit: null,
      files: [
        { file: expect.any(String), path: '.stdout', bytes: 40_000, mediaType: 'text/plain' },
      ],
    },
  });
});

test('it reads a file back after a rebuild of its tables from the log', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/chard.txt', 'chard');
  const owner = await ctx.rebuildForOwner();
  const read = await owner.act('code.read-file', { file });

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [
      { type: 'code.file', id: file },
      { type: 'code.run', id: expect.any(String) },
    ],
    value: { kind: 'file', name: 'chard.txt', mediaType: 'text/plain', content: btoa('chard') },
  });
});

test('it forgets a run with its files and the sends of them, and counts what it erased', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/leek.txt', 'leek', 'weekly-harvest');

  await ctx.task('weekly-harvest').act('code.send-file', { file: written.file, caption: 'Leeks' });

  const forgotten = await ctx.owner.act('code.forget', { run: written.run });

  expect(forgotten).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: { kind: 'forgotten', files: 1, sends: 1, erasedEvents: 4, erasedResults: 2 },
  });
});

test('it reads no file of a forgotten run after a rebuild of its tables from the log', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/leek.txt', 'leek');

  await ctx.owner.act('code.forget', { run: written.run });

  const owner = await ctx.rebuildForOwner();
  const read = await owner.act('code.read-file', { file: written.file });

  expect(read).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'not-found' },
  });
});

test('it answers a second forget of the same run as not found', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/leek.txt', 'leek');

  await ctx.owner.act('code.forget', { run: written.run });

  const again = await ctx.owner.act('code.forget', { run: written.run });

  expect(again).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'not-found' },
  });
});

test('it keeps nothing from a run whose input file the owner forgot during the run', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/greens.txt', 'kale');

  ctx.fake.gate.isHeld = true;

  const running = ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat greens.txt\nwrite out/copy.txt copy',
    files: [{ path: 'greens.txt', file: written.file }],
  });

  await waitFor(() => {
    expect(ctx.fake.gate.waiting).toHaveLength(1);
  });

  await ctx.owner.act('code.forget', { run: written.run });

  ctx.fake.gate.waiting[0]?.resolve();

  const result = await running;

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'refused',
      message: `The file ${written.file} was forgotten during the run, so nixie kept nothing from it.`,
    },
  });
});

test('it marks each file name and path a program chose as text nixie did not write', async () => {
  const ctx = await setupTest();

  const listings = [...ctx.conversation.list(), ...ctx.owner.list()];

  expect(listings.map((listing) => [listing.operation, listing.output])).toMatchObject([
    [
      'code.run',
      { properties: { files: { items: { properties: { path: { meaning: 'outside-text' } } } } } },
    ],
    ['code.send-file', { properties: { name: { meaning: 'outside-text' } } }],
    ['code.read-file', { properties: { name: { meaning: 'outside-text' } } }],
    ['code.forget', {}],
  ]);
});
