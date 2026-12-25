import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedClear, seedStaleProjections } from '@heynixie/events/test-utils';
import { files } from '@heynixie/files';
import type { PictureRegion } from '@heynixie/files';
import {
  PNG,
  createOutsideStorage,
  createShed,
  encodeTestPicture,
} from '@heynixie/files/test-utils';
import { field } from '@heynixie/kernel';
import type { ActionID, Actor, Clock, SubjectRef } from '@heynixie/kernel';
import { forgetAndReadTraces, startTestHost } from '@heynixie/kernel/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import type { SandboxFailure } from '@heynixie/sandboxes';
import { threads } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { code } from './code.ts';
import { createFakeCodeRuntime } from './test-utils/create-fake-code-runtime.ts';
import { runFakeLines } from './test-utils/run-fake-lines.ts';

async function setupTest(image: string | null = 'code-test') {
  const writtenFile = z.object({ fileID: z.string() });
  const ranFiles = z.object({ run: z.string(), files: z.array(writtenFile) });
  const ranStream = z.object({ stdout: writtenFile });
  const fake = createFakeCodeRuntime(runFakeLines);
  const failures: SandboxFailure[] = [];

  // The running host's clock, which each run reads its wall time and call limit from, as the
  // sandboxes service does.
  const clock: Clock = {
    now: () => running.host.clock.now(),
    sleep: (durationMs, signal) => running.host.clock.sleep(durationMs, signal),
  };

  const outside = createOutsideStorage();
  const user: Actor = { id: 'user', label: 'you' };
  const assistant: Actor = { id: 'assistant', label: 'the assistant' };

  // Fresh instances for each host, since each use binds to one running service.
  const createParts = () => {
    const service = files.create({
      storage: outside.storage,
      userID: user.id,
      threadType: 'threads.thread',
      scrubBytes: (bytes) => bytes,
      opensUploads: (threadID) => threadID === 'conversation',
      uploads: [{ types: ['image/png'], maxBytes: 1_000_000 }],
    });

    const threading = threads.create({
      actorID: assistant.id,
      userID: user.id,
      operationsFor: () => ['code.run', 'code.send-file', 'shed.paint'],
      isKindNamed: () => true,
      wakeLimit: { times: 4, tells: 'conversation' },
      giveFiles: service.give,
    });

    const bench = buildBench({});

    const coding = code({
      image,
      clock,
      threadID: 'conversation',
      onFailure: () => {},
    });

    const sandboxesService = sandboxes.create({
      runtime: fake.runtime,
      onFailure: (failure) => {
        failures.push(failure);
      },
    });

    const shed = createShed();

    return {
      bench,
      service,
      shed,
      threading,
      isDrawnByCode: coding.isDrawnByCode,
      features: [coding.feature, shed.feature, bench.feature],
      services: [service, sandboxesService, threading],
    };
  };

  const first = createParts();

  const testHost = await startTestHost({
    services: first.services,
    features: first.features,
    actors: [user, assistant],
  });

  const running = { host: testHost };

  await testHost.host.writePorts((wired) =>
    first.bench.work.open(wired, { id: 'conversation', cause: [] }),
  );

  const reach = ['code.run', 'code.send-file', 'shed.paint'] as const;

  const inThread = (threadID: string) =>
    testHost.host.capability(assistant, [...reach], {
      cause: [{ type: 'threads.thread', id: threadID }],
    });

  const capabilityOfUser = () =>
    testHost.host.capability(user, [
      'code.forget',
      'code.read-sent',
      'files.open',
      'files.list',
      'files.upload',
      'kernel.forget',
    ]);

  const writeRun = async (path: string, text: string, threadID = 'conversation') => {
    const result = await inThread(threadID).act('code.run', {
      language: 'bash',
      program: `write ${path} ${text}`,
    });

    invariant(result.kind === 'done', `the run ended ${JSON.stringify(result)}`);

    const ran = ranFiles.parse(result.value);
    const [file] = ran.files;

    invariant(file !== undefined, 'the run wrote one file');

    return { run: ran.run, file: file.fileID };
  };

  return {
    fake,
    advance: (durationMs: number) => {
      running.host.clock.advance(durationMs);
    },
    failures,
    outside,

    // What the user's own view of the conversation shows.
    readShown: async () => {
      const shown = await testHost.read(first.bench.feature, (tx) =>
        first.bench.work.readRecord(tx.wired, 'conversation', { limit: 100 }),
      );

      return shown.map((message) => ({
        sender: message.sender,
        value: message.value,
        state: message.state,
        wakes: message.wakesAtMs !== null,
      }));
    },
    endConversation: () =>
      testHost.host.writePorts((wired) =>
        first.bench.work.finish(wired, 'conversation', { leave: 'ended' }),
      ),

    // Starts a new host over the same store and runtime, as a start after a kill does: the old
    // host's handle refuses every write from the moment the restart begins.
    restart: async () => {
      const parts = createParts();

      running.host = await running.host.restart(parts.features, parts.services);
    },
    cleanUp: () => running.host.runWorker('sandboxes.clean-up'),

    // How many sandboxes the service still holds a note of.
    countNotes: async () => {
      const began = await running.host.readKindPayloads('sandboxes.began');
      const gone = await running.host.readKindPayloads('sandboxes.gone');

      return began.length - gone.length;
    },
    stopThread: (threadID: string) => {
      const owner = first.threading.owner;

      invariant(owner !== undefined, 'the threads service has an owner');

      return running.host.write(owner, (tx) =>
        tx.stopCause({ type: 'threads.thread', id: threadID }),
      );
    },
    user: capabilityOfUser(),
    conversation: inThread('conversation'),
    looker: testHost.host.capability(assistant, ['files.look'], {
      cause: [{ type: 'threads.thread', id: 'conversation' }],
    }),
    outsideThreads: testHost.host.capability(assistant, [...reach]),
    task: (taskID: string) => inThread(`tasks/${taskID}`),
    conversationThenTask: (taskID: string) =>
      testHost.host.capability(assistant, [...reach], {
        cause: [
          { type: 'threads.thread', id: 'conversation' },
          { type: 'threads.thread', id: `tasks/${taskID}` },
        ],
      }),
    writeRun,

    // Which of the files the caller is told were sent to you.
    readSent: async (
      by: Pick<ReturnType<typeof capabilityOfUser>, 'actByName'>,
      fileIDs: readonly string[],
    ) => {
      const read = await by.actByName('code.read-sent', { fileIDs });

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return z.strictObject({ sent: z.array(z.string()) }).parse(read.value).sent;
    },
    readRanFiles: (value: unknown) => ranFiles.parse(value).files.map((file) => file.fileID),
    readKeptStream: (value: unknown) => ranStream.parse(value).stdout.fileID,
    isDrawnByCode: (fileID: string) =>
      testHost.read(first.bench.feature, (tx) => first.isDrawnByCode(tx.wired, fileID)),
    writeFile: async (path: string, text: string, threadID?: string) => {
      const written = await writeRun(path, text, threadID);

      return written.file;
    },
    paint: async () => {
      const painted = await inThread('conversation').act('shed.paint', { subject: 'beans' });

      invariant(painted.kind === 'done', `painting ended ${JSON.stringify(painted)}`);

      return z.object({ picture: z.string() }).parse(painted.value).picture;
    },

    // Uploads a photo as you, and sends it to the task in a message.
    sendPhotoToTask: async (taskID: string) => {
      const photo = await encodeTestPicture({ width: 40, height: 30 }, 'png');

      const made = await capabilityOfUser().actByName('files.upload', {
        mediaType: 'image/png',
        bytes: photo.length,
      });

      invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

      const file = z.object({ file: z.string() }).parse(made.value).file;

      await first.service.web.writeUpload(file, { name: 'fence.png', bytes: photo });

      const givenFile = field.file();
      const schema = z.toJSONSchema(z.object({ file: givenFile }));

      await testHost.host.writePorts((wired) =>
        first.service.give(wired, {
          schema,
          value: { file },
          threadID: `tasks/${taskID}`,
          message: { type: 'threads.message', id: 'message-1' },
          from: { kind: 'action', action: { actor: user, cause: [] } },
        }),
      );

      return file;
    },

    // Reads part of a picture as a request of the conversation does.
    readPicture: (file: string, region: PictureRegion) =>
      first.service.readThreadFile.readPicture('conversation', file, {
        longEdge: 80,
        maxBytes: 1_000_000,
        region,
      }),

    // Saves a picture that every thread may open, as a library of pictures does.
    writeSharedPicture: async () => {
      const staged = await first.shed.files.stage({
        name: 'cove.png',
        mediaType: 'image/png',
        bytes: PNG,
      });

      const saved = await testHost.host.writePorts((wired) =>
        first.shed.files.save(wired, staged, { copies: [], isShared: true }),
      );

      return saved.id;
    },
    damageFile: (fileID: string) => {
      const sealed = outside.held.get(fileID);

      invariant(sealed !== undefined, `the storage holds no bytes for ${fileID}`);

      outside.held.set(
        fileID,
        sealed.map((byte, index) => (index === sealed.length - 1 ? byte ^ 1 : byte)),
      );
    },
    forget: (subject: SubjectRef) => capabilityOfUser().act('kernel.forget', { subject }),
    readActionPayloads: (actionID: ActionID) => testHost.readActionPayloads(actionID),
    forgetRunAndReadTraces: (run: string, words: string) =>
      forgetAndReadTraces(testHost, {
        words,
        forget: () => capabilityOfUser().actByName('code.forget', { run }),
      }),
    forgetActionAndReadTraces: (actionID: ActionID, words: string) =>
      forgetAndReadTraces(testHost, {
        words,
        forget: () =>
          capabilityOfUser().act('kernel.forget', {
            subject: { type: 'kernel.action', id: actionID },
          }),
      }),
    forgetFileAndReadTraces: (file: string, words: string) =>
      forgetAndReadTraces(testHost, {
        words,
        forget: () =>
          capabilityOfUser().act('kernel.forget', { subject: { type: 'files.file', id: file } }),
      }),
    rebuildForUser: async () => {
      await seedStaleProjections(testHost.store);

      const restarted = await testHost.restart();

      return restarted.host.capability(user, [
        'code.forget',
        'code.read-sent',
        'code.send-file',
        'files.open',
      ]);
    },
    damageRun: async (run: string) => {
      const ran = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('subject_type', '=', 'code.run')
          .where('subject_id', '=', run)
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedClear(testHost.store, ran.event_id);
    },
    readStoreText: () => Buffer.from(testHost.store.readBytes()).toString('latin1'),
    readOutsideText: () =>
      [...outside.held.values()].map((sealed) => Buffer.from(sealed).toString('latin1')).join(''),
  };
}

test('it runs a program, returns what it printed, and keeps each file it wrote sealed', async () => {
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
      { type: 'files.file', id: expect.any(String) },
    ],
    value: {
      kind: 'ran',
      run: expect.any(String),
      exitCode: 0,
      signal: null,
      stdout: { text: 'marigold-stdout\n', bytes: 16, isCut: false, fileID: null },
      stderr: { text: '', bytes: 0, isCut: false, fileID: null },
      limit: null,
      filesLeftOut: 0,
      seconds: 0,
      files: [{ fileID: expect.any(String), path: 'out/harvest.csv' }],
      pictures: [],
      isPrivate: false,
    },
    changed: expect.any(String),
  });

  expect(ctx.readStoreText() + ctx.readOutsideText()).not.toMatch(
    /marigold-stdout|parsnip,4|harvest\.csv/u,
  );
});

test('it names a file by its bare name, and types it by its extension', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/beds/harvest.csv', 'parsnip,4');
  const opened = await ctx.user.actByName('files.open', { file });

  expect(opened).toMatchObject({
    kind: 'done',
    value: { name: 'harvest.csv', mediaType: 'text/csv', bytes: 9 },
  });
});

test('it copies a file of an earlier run into a later run of the same thread', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/roots.csv', 'turnip,7');

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat data/roots.csv',
    files: [{ path: 'data/roots.csv', fileID: file }],
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: { kind: 'ran', stdout: { text: 'turnip,7' } },
  });
});

test('it reads any file its thread may open, such as one another feature saved there', async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint();

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat beans.png',
    files: [{ path: 'beans.png', fileID: picture }],
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: { kind: 'ran', stdout: { text: expect.stringContaining('PNG\r\n') } },
  });
});

test("it refuses a task's file to the conversation and to another task", async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/a.txt', 'leek', 'tasks/weekly-harvest');

  const input = {
    language: 'bash' as const,
    program: 'cat a.txt',
    files: [{ path: 'a.txt', fileID: file }],
  };

  const results = [
    await ctx.conversation.act('code.run', input),
    await ctx.task('seed-order').act('code.run', input),
  ];

  const refused = {
    kind: 'invalid',
    issues: [
      {
        path: ['files', 0, 'fileID'],
        message:
          'no file you can open has this ID; check the ID, or ask for the file to be uploaded again',
      },
    ],
  } as const;

  expect({ results, created: ctx.fake.made.length }).toStrictEqual({
    results: [refused, refused],
    created: 1,
  });
});

test("it refuses the conversation's file to a task", async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/onion.txt', 'onion');

  const result = await ctx.task('weekly-harvest').act('code.run', {
    language: 'bash',
    program: 'cat onion.txt',
    files: [{ path: 'onion.txt', fileID: file }],
  });

  expect(result).toMatchObject({ kind: 'invalid', issues: [{ path: ['files', 0, 'fileID'] }] });
});

test('it keeps a file to the task when the cause names the conversation, then the task', async () => {
  const ctx = await setupTest();

  const ran = await ctx.conversationThenTask('weekly-harvest').act('code.run', {
    language: 'bash',
    program: 'write out/garlic.txt garlic',
  });

  invariant(ran.kind === 'done', 'the run wrote a file');

  const [file] = ctx.readRanFiles(ran.value);

  const input = {
    language: 'bash' as const,
    program: 'cat garlic.txt',
    files: [{ path: 'garlic.txt', fileID: file ?? '' }],
  };

  const results = [
    await ctx.conversation.act('code.run', input),
    await ctx.task('weekly-harvest').act('code.run', input),
  ];

  expect(results).toMatchObject([
    { kind: 'invalid' },
    { kind: 'done', value: { kind: 'ran', stdout: { text: 'garlic' } } },
  ]);
});

test('it keeps the file of a run whose cause names no thread out of every thread, and opens it to you', async () => {
  const ctx = await setupTest();

  const ran = await ctx.outsideThreads.act('code.run', {
    language: 'bash',
    program: 'write out/chive.txt chive',
  });

  invariant(ran.kind === 'done', 'the run wrote a file');

  const [file] = ctx.readRanFiles(ran.value);

  invariant(file !== undefined, 'the run wrote one file');

  const inConversation = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat chive.txt',
    files: [{ path: 'chive.txt', fileID: file }],
  });

  const opened = await ctx.user.actByName('files.open', { file });

  expect({ inConversation, opened }).toMatchObject({
    inConversation: { kind: 'invalid', issues: [{ path: ['files', 0, 'fileID'] }] },
    opened: { kind: 'done', value: { name: 'chive.txt', bytes: 5 } },
  });
});

test("it opens a task's file to the conversation only once the task sends it", async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/beet.txt', 'beet', 'tasks/weekly-harvest');

  const input = {
    language: 'bash' as const,
    program: 'cat beet.txt',
    files: [{ path: 'beet.txt', fileID: written.file }],
  };

  const before = await ctx.conversation.act('code.run', input);

  const sent = await ctx
    .task('weekly-harvest')
    .act('code.send-file', { fileID: written.file, caption: 'The beet count' });

  const after = await ctx.conversation.act('code.run', input);
  const shown = await ctx.readShown();

  expect({ before: before.kind, sent, after, shown }).toMatchObject({
    before: 'invalid',
    sent: { kind: 'done', value: { kind: 'sent', file: written.file } },
    after: { kind: 'done', value: { stdout: { text: 'beet' } } },
    shown: [
      {
        sender: 'code',
        value: { text: 'The beet count', fileIDs: [written.file] },
        state: 'present',
        wakes: false,
      },
    ],
  });
});

test('it takes back a sent file once the user forgets the code run that wrote it', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/beet.txt', 'beet');

  await ctx.conversation.act('code.send-file', { fileID: written.file });
  await ctx.forget({ type: 'code.run', id: written.run });

  const shown = await ctx.readShown();

  expect(shown.map((message) => message.state)).toStrictEqual(['forgotten']);
});

test('it sends a file that no code run wrote as the source of its own message', async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint();

  await ctx.conversation.act('code.send-file', { fileID: picture });

  const before = await ctx.readShown();

  await ctx.forget({ type: 'files.file', id: picture });

  const after = await ctx.readShown();

  expect({ before, after }).toMatchObject({
    before: [{ value: { text: '', fileIDs: [picture] }, state: 'present' }],
    after: [{ state: 'forgotten' }],
  });
});

test('it keeps the message in which it sent a photo, without the photo, once the user forgets the message that brought it', async () => {
  const ctx = await setupTest();
  const photo = await ctx.sendPhotoToTask('fence');

  await ctx.conversation.act('code.send-file', { fileID: photo });
  await ctx.forget({ type: 'threads.message', id: 'message-1' });

  const shown = await ctx.readShown();
  const opened = await ctx.user.actByName('files.open', { file: photo });

  expect({ states: shown.map((message) => message.state), opened: opened.kind }).toStrictEqual({
    states: ['present'],
    opened: 'refused',
  });
});

test('it looks at one corner of a photo that you sent to a task, and sends it to you, from the conversation', async () => {
  const ctx = await setupTest();
  const photo = await ctx.sendPhotoToTask('fence');

  const region = { left: 0, top: 0, width: 0.5, height: 0.25 };

  const looked = await ctx.looker.actByName('files.look', { fileID: photo, region });
  const corner = await ctx.readPicture(photo, region);
  const sent = await ctx.conversation.act('code.send-file', { fileID: photo });
  const shown = await ctx.readShown();

  expect({ looked, corner, sent: sent.kind, shown }).toMatchObject({
    looked: { kind: 'done', value: { picture: { file: photo, region } } },
    corner: { kind: 'picture', width: 80, height: 32 },
    sent: 'done',
    shown: [{ value: { fileIDs: [photo] } }],
  });
});

test('it lets a task send you a file in a nixie with no code image', async () => {
  const ctx = await setupTest(null);
  const photo = await ctx.sendPhotoToTask('fence');
  const sent = await ctx.task('fence').act('code.send-file', { fileID: photo });
  const marked = await ctx.user.actByName('code.read-sent', { fileIDs: [photo] });
  const shown = await ctx.readShown();

  expect({ sent, marked, shown }).toMatchObject({
    sent: { kind: 'done', value: { kind: 'sent', file: photo } },
    marked: { kind: 'done', value: { sent: [photo] } },
    shown: [{ value: { fileIDs: [photo] } }],
  });
});

test('it refuses to send a photo that you sent to another task', async () => {
  const ctx = await setupTest();
  const photo = await ctx.sendPhotoToTask('fence');
  const sent = await ctx.task('seeds').act('code.send-file', { fileID: photo });

  expect(sent.kind).toBe('invalid');
});

test('it sends a shared picture from any thread', async () => {
  const ctx = await setupTest();
  const picture = await ctx.writeSharedPicture();
  const sent = await ctx.task('seeds').act('code.send-file', { fileID: picture });

  expect(sent).toMatchObject({ kind: 'done', value: { kind: 'sent', file: picture } });
});

test('it leaves the kept streams of a run out of the list of files', async () => {
  const ctx = await setupTest();

  await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'fill 40000\nwrite out/a.csv a',
  });

  const listed = await ctx.user.actByName('files.list', { limit: 30 });

  expect(listed).toMatchObject({ kind: 'done', value: { files: [{ name: 'a.csv' }] } });
});

test('it refuses to send a file the thread may not open', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/kale.txt', 'kale');
  const result = await ctx.task('weekly-harvest').act('code.send-file', { fileID: file });
  const shown = await ctx.readShown();

  expect({ result, shown }).toStrictEqual({
    result: {
      kind: 'invalid',
      issues: [
        {
          path: ['fileID'],
          message:
            'no file you can open has this ID; check the ID, or ask for the file to be uploaded again',
        },
      ],
    },
    shown: [],
  });
});

test('it refuses to send a file whose stored bytes are damaged, and delivers nothing', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/turnip.txt', 'turnip');

  ctx.damageFile(file);

  const result = await ctx.conversation.act('code.send-file', { fileID: file });
  const shown = await ctx.readShown();

  expect({ result, shown }).toStrictEqual({
    result: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: {
        kind: 'refused',
        message: `The stored copy of the file ${file} is damaged, so nixie cannot read it.`,
      },
    },
    shown: [],
  });
});

test('it refuses to send a file whose stored bytes are gone, and delivers nothing', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/swede.txt', 'swede');

  ctx.outside.held.delete(file);

  const result = await ctx.conversation.act('code.send-file', { fileID: file });
  const shown = await ctx.readShown();

  expect({ result, shown }).toStrictEqual({
    result: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: {
        kind: 'refused',
        message: `No file ${file} is open to this conversation or task. It may have been forgotten.`,
      },
    },
    shown: [],
  });
});

test('it refuses to send a file once the conversation has ended, and says why', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/parsnip.txt', 'parsnip');

  await ctx.endConversation();

  const result = await ctx.conversation.act('code.send-file', { fileID: file });
  const shown = await ctx.readShown();

  expect({ result, shown }).toStrictEqual({
    result: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: {
        kind: 'refused',
        message: 'The conversation did not take the file, so nixie sent nothing: it has ended.',
      },
    },
    shown: [],
  });
});

test('it keeps nothing from a run whose input file was forgotten between its prepare and its commit', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/greens.txt', 'kale');

  ctx.fake.gate.isHeld = true;

  const running = ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat greens.txt\nwrite out/copy.txt copy',
    files: [{ path: 'greens.txt', fileID: file }],
  });

  await waitFor(() => {
    expect(ctx.fake.gate.waiting).toHaveLength(1);
  });

  await ctx.forget({ type: 'files.file', id: file });

  ctx.fake.gate.waiting[0]?.resolve();

  const result = await running;

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'A forget came during this action, so nixie kept nothing from it.',
  });
});

test('it opens each sandbox from the code image with no network, no answer and the code limits', async () => {
  const ctx = await setupTest();

  await ctx.conversation.act('code.run', { language: 'bash', program: 'echo 1' });

  expect(ctx.fake.made).toStrictEqual([
    {
      id: expect.any(String),
      spec: {
        image: 'code-test',
        limits: { vcpus: 1, memoryMiB: 512, diskMiB: 1024 },
        network: 'none',
      },
      hasAnswer: false,
    },
  ]);
});

test('it gives each run a sandbox of its own, and destroys it when the program ends, before it answers', async () => {
  const ctx = await setupTest();

  await ctx.conversation.act('code.run', { language: 'bash', program: 'echo 1' });
  await ctx.conversation.act('code.run', { language: 'bash', program: 'echo 2' });

  const made = ctx.fake.made.map((sandbox) => sandbox.id);

  expect({ made: made.length, destroyed: ctx.fake.destroyed }).toStrictEqual({
    made: 2,
    destroyed: made,
  });
});

test('it destroys the sandbox and returns the call-time error when the call passes 120 s', async () => {
  const ctx = await setupTest();

  const runLines = ctx.fake.exec;
  const started = Promise.withResolvers<void>();

  // a program that ignores the stop at its wall time, as a runtime that lost the guest does
  ctx.fake.exec = (command, held, signal) => {
    if (command.argv[0] !== 'setpriv') {
      return runLines(command, held, signal);
    }

    started.resolve();

    return Promise.withResolvers<never>().promise;
  };

  const running = ctx.conversation.act('code.run', { language: 'bash', program: 'echo 1' });

  await started.promise;

  ctx.advance(120_000);

  const result = await running;

  await waitFor(() => {
    expect(ctx.fake.destroyed).toHaveLength(1);
  });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'refused',
      message: 'The code run took more than 120 s, so nixie stopped it.',
    },
  });
});

test('it retries a failed destroy every 60 s, and holds the slot until it succeeds', async () => {
  const ctx = await setupTest();

  const record = ctx.fake.at;
  const runtime = { isDown: true };

  ctx.fake.at = (moment, id) =>
    moment === 'destroy' && runtime.isDown
      ? Promise.reject(new Error('the runtime is down'))
      : record(moment, id);

  await ctx.conversation.act('code.run', { language: 'bash', program: 'echo 1' });
  await ctx.conversation.act('code.run', { language: 'bash', program: 'echo 2' });

  const refused = await ctx.conversation.act('code.run', { language: 'bash', program: 'echo 3' });

  runtime.isDown = false;

  ctx.advance(60_000);

  await waitFor(() => {
    expect(ctx.fake.destroyed).toHaveLength(2);
  });

  const afterRetry = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'echo 4',
  });

  expect({ refused, afterRetry: afterRetry.kind }).toStrictEqual({
    refused: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: {
        kind: 'refused',
        message:
          '2 code runs are in progress, which is the most at once. Call again when one has returned.',
      },
    },
    afterRetry: 'done',
  });
});

test('it destroys its sandbox and runs nothing when its thread stops during the create', async () => {
  const ctx = await setupTest();

  const runLines = ctx.fake.exec;
  const programs: string[] = [];

  ctx.fake.exec = (command, held, signal) => {
    programs.push(command.argv.join(' '));

    return runLines(command, held, signal);
  };

  ctx.fake.gate.isHeld = true;

  const running = ctx.task('seed-order').act('code.run', { language: 'bash', program: 'echo 1' });

  await waitFor(() => {
    expect(ctx.fake.gate.waiting).toHaveLength(1);
  });

  await ctx.stopThread('tasks/seed-order');

  ctx.fake.gate.waiting[0]?.resolve();

  const result = await running;

  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(0);
  });

  expect({ result, programs, made: ctx.fake.made.length }).toStrictEqual({
    result: { kind: 'revoked', cause: { type: 'threads.thread', id: 'tasks/seed-order' } },
    programs: [],
    made: 1,
  });
});

test('it destroys its sandbox and runs nothing when its thread is forgotten during the create, and the thread runs code again', async () => {
  const ctx = await setupTest();

  // A thread has a record by the time its code runs, and here its first run leaves one.
  await ctx.task('seed-order').act('code.run', { language: 'bash', program: 'echo 0' });

  const runLines = ctx.fake.exec;
  const programs: string[] = [];

  ctx.fake.exec = (command, held, signal) => {
    programs.push(command.argv.join(' '));

    return runLines(command, held, signal);
  };

  ctx.fake.gate.isHeld = true;

  const running = ctx.task('seed-order').act('code.run', { language: 'bash', program: 'echo 1' });

  await waitFor(() => {
    expect(ctx.fake.gate.waiting).toHaveLength(1);
  });

  await ctx.forget({ type: 'threads.thread', id: 'tasks/seed-order' });

  ctx.fake.gate.waiting[0]?.resolve();

  const result = await running;

  await waitFor(() => {
    expect(ctx.fake.held.size).toBe(0);
  });

  const forgottenPrograms = [...programs];

  ctx.fake.gate.isHeld = false;

  const again = await ctx
    .task('seed-order')
    .act('code.run', { language: 'bash', program: 'echo 2' });

  expect({
    result,
    programs: forgottenPrograms,
    made: ctx.fake.made.length,
    again: again.kind,
  }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'A forget came during this action, so nixie kept nothing from it.',
    },
    programs: [],
    made: 3,
    again: 'done',
  });
});

test("it removes a run's sandbox and note on the next start when the old host's destroy failed", async () => {
  const ctx = await setupTest();

  const record = ctx.fake.at;
  const runtime = { isDown: true };

  ctx.fake.at = (moment, id) =>
    moment === 'destroy' && runtime.isDown
      ? Promise.reject(new Error('the runtime is down'))
      : record(moment, id);

  const runLines = ctx.fake.exec;
  const started = Promise.withResolvers<void>();

  // a program that runs until it is stopped, as a long one does
  ctx.fake.exec = (command, held, signal) => {
    if (command.argv[0] !== 'setpriv') {
      return runLines(command, held, signal);
    }

    started.resolve();

    const stopped = Promise.withResolvers<never>();

    signal?.addEventListener('abort', () => {
      stopped.reject(new Error('the program was stopped'));
    });

    return stopped.promise;
  };

  const running = ctx.conversation.act('code.run', { language: 'bash', program: 'echo 1' });

  await started.promise;

  await ctx.restart();
  await Promise.allSettled([running]);

  const heldAfterRestart = ctx.fake.held.size;

  runtime.isDown = false;

  await ctx.cleanUp();

  expect({
    heldAfterRestart,
    held: ctx.fake.held.size,
    notes: await ctx.countNotes(),
  }).toStrictEqual({ heldAfterRestart: 1, held: 0, notes: 0 });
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

  expect({ third, specs: ctx.fake.made.length }).toStrictEqual({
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

  ctx.damageFile(file);

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat radish.txt',
    files: [{ path: 'radish.txt', fileID: file }],
  });

  expect({ result, created: ctx.fake.made.length }).toStrictEqual({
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

test('it returns a stream past 32 KiB as a file that counts toward neither files limit', async () => {
  const ctx = await setupTest();

  const writes = Array.from({ length: 50 }, (_, index) => `write out/${String(index)}.txt x`);

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: ['fill 40000', ...writes].join('\n'),
  });

  invariant(result.kind === 'done', 'the run ended');

  const stream = ctx.readKeptStream(result.value);

  const opened = await ctx.user.actByName('files.open', { file: stream });

  expect({ result, opened }).toMatchObject({
    result: {
      value: {
        kind: 'ran',
        stdout: { text: 'a'.repeat(32_768), bytes: 40_000, isCut: false, fileID: stream },
        limit: null,
        files: Array.from({ length: 50 }, () => ({ path: expect.stringMatching(/^out\//u) })),
      },
    },
    opened: { kind: 'done', value: { name: '.stdout', mediaType: 'text/plain', bytes: 40_000 } },
  });
});

test('it refuses to send a kept stream of a code run, after a rebuild of its tables too', async () => {
  const ctx = await setupTest();

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'fill 40000',
  });

  invariant(result.kind === 'done', 'the run ended');

  const stream = ctx.readKeptStream(result.value);

  const before = await ctx.conversation.act('code.send-file', { fileID: stream });
  const shown = await ctx.readShown();
  const rebuilt = await ctx.rebuildForUser();
  const after = await rebuilt.actByName('code.send-file', { fileID: stream });

  const refused = {
    kind: 'refused',
    refusal: {
      message: `The file ${stream} is the output of a code run, not a file it wrote. Send a file from its files list.`,
    },
  };

  expect({ before, after, shown }).toMatchObject({ before: refused, after: refused, shown: [] });
});

test('it shows the first four pictures by path, past the tables beside them, and stores all five', async () => {
  const ctx = await setupTest();

  const result = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: [
      'write out/a.csv 1',
      'write out/b.csv 2',
      'write out/c.csv 3',
      'write out/d.png not-a-picture',
      'write out/z5.gif GIF89a',
      'write out/z1.gif GIF89a',
      'write out/z3.gif GIF89a',
      'write out/z2.gif GIF89a',
      'write out/z4 GIF89a',
    ].join('\n'),
  });

  invariant(result.kind === 'done', 'the run ended');

  const written = ctx.readRanFiles(result.value);

  const listed = await ctx.user.actByName('files.list', { limit: 30 });

  expect({ value: result.value, listed }).toMatchObject({
    value: {
      files: [
        'out/a.csv',
        'out/b.csv',
        'out/c.csv',
        'out/d.png',
        'out/z1.gif',
        'out/z2.gif',
        'out/z3.gif',
        'out/z4',
        'out/z5.gif',
      ].map((path) => ({ path })),
      pictures: written.slice(4, 8),
    },
    listed: { value: { files: written.map((file) => ({ file })) } },
  });
});

test('it knows a file that a code run made from no file, after a forget too, from one that could hold a photo', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/leek.txt', 'leek');
  const photo = await ctx.sendPhotoToTask('fence');

  const cropped = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'write out/cropped.txt fence',
    files: [{ path: 'fence.png', fileID: photo }],
  });

  invariant(cropped.kind === 'done', cropped.kind);

  const [crop] = ctx.readRanFiles(cropped.value);

  const before = await ctx.isDrawnByCode(written.file);

  await ctx.user.actByName('code.forget', { run: written.run });

  expect({
    before,
    after: await ctx.isDrawnByCode(written.file),
    cropped: await ctx.isDrawnByCode(crop ?? ''),
    photo: await ctx.isDrawnByCode(photo),
  }).toStrictEqual({ before: true, after: true, cropped: false, photo: false });
});

test('it forgets a run with its files and the messages that sent them, and counts what it erased', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/leek.txt', 'leek', 'tasks/weekly-harvest');

  await ctx
    .task('weekly-harvest')
    .act('code.send-file', { fileID: written.file, caption: 'Leeks' });

  const forgotten = await ctx.user.actByName('code.forget', { run: written.run });
  const opened = await ctx.user.actByName('files.open', { file: written.file });

  expect({ forgotten, opened }).toStrictEqual({
    forgotten: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: { kind: 'forgotten', files: 1, erasedEvents: 4, erasedResults: 2 },
      changed: expect.any(String),
    },
    opened: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'no-file' },
      sentence: 'The file is gone.',
    },
  });
});

test('it says a quote may stay when it forgets a run with a damaged record', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/leek.txt', 'leek');

  await ctx.damageRun(written.run);

  const forgotten = await ctx.user.actByName('code.forget', { run: written.run });

  expect(forgotten).toMatchObject({
    kind: 'done',
    value: { kind: 'forgotten', files: 1, mayLeaveQuotes: true },
  });
});

test("it counts a run's files after a rebuild of its tables from the log", async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/chard.txt', 'chard');
  const user = await ctx.rebuildForUser();
  const forgotten = await user.actByName('code.forget', { run: written.run });

  expect(forgotten).toMatchObject({ kind: 'done', value: { kind: 'forgotten', files: 1 } });
});

test('it leaves a file an earlier forget erased out of the count of a run it forgets', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/radish.txt', 'radish');

  await ctx.forget({ type: 'files.file', id: written.file });

  const forgotten = await ctx.user.actByName('code.forget', { run: written.run });

  expect(forgotten).toMatchObject({ kind: 'done', value: { kind: 'forgotten', files: 0 } });
});

test('it opens no file of a forgotten run after a rebuild of its tables from the log', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/leek.txt', 'leek');

  await ctx.user.actByName('code.forget', { run: written.run });

  const user = await ctx.rebuildForUser();
  const opened = await user.actByName('files.open', { file: written.file });

  expect(opened).toMatchObject({ kind: 'refused', refusal: { kind: 'no-file' } });
});

test('it answers a second forget of the same run as not found', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/leek.txt', 'leek');

  await ctx.user.actByName('code.forget', { run: written.run });

  const again = await ctx.user.actByName('code.forget', { run: written.run });

  expect(again).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'not-found' },
  });
});

test('it keeps nothing from a run whose input file the user forgot during the run', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/greens.txt', 'kale');

  ctx.fake.gate.isHeld = true;

  const running = ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat greens.txt\nwrite out/copy.txt copy',
    files: [{ path: 'greens.txt', fileID: written.file }],
  });

  await waitFor(() => {
    expect(ctx.fake.gate.waiting).toHaveLength(1);
  });

  await ctx.user.actByName('code.forget', { run: written.run });

  ctx.fake.gate.waiting[0]?.resolve();

  const result = await running;

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'A forget came during this action, so nixie kept nothing from it.',
  });
});

test('it marks each file a run reads, writes or sends as a file, and its output as outside text', async () => {
  const ctx = await setupTest();

  const listings = ctx.conversation.reach
    .filter((name) => name !== 'shed.paint')
    .flatMap((name) => ctx.conversation.findListing(name) ?? []);

  expect(
    listings.map((listing) => [listing.operation, listing.input, listing.output]),
  ).toMatchObject([
    [
      'code.run',
      { properties: { files: { items: { properties: { fileID: { field: 'file' } } } } } },
      {
        properties: {
          stdout: { properties: { text: { field: 'outside-text' } } },
          files: { items: { properties: { fileID: { field: 'file' } } } },
          pictures: { items: { field: 'file' } },
        },
      },
    ],
    [
      'code.send-file',
      { properties: { fileID: { field: 'file' } } },
      { properties: { file: { field: 'file' } } },
    ],
  ]);
});

test('it loses what a run printed once the user forgets a file it read, and keeps each file it wrote', async () => {
  const ctx = await setupTest();
  const input = await ctx.writeFile('out/greens.txt', 'kale-marker-3391');

  const ran = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat greens.txt\nwrite out/copy.txt copy',
    files: [{ path: 'greens.txt', fileID: input }],
  });

  invariant(ran.kind === 'done', `the run ended ${ran.kind}`);

  const made = z.object({ run: z.string() }).parse(ran.value);
  const [copy = ''] = ctx.readRanFiles(ran.value);

  const traces = await ctx.forgetFileAndReadTraces(input, 'kale-marker-3391');
  const opened = await ctx.user.actByName('files.open', { file: copy });
  const forgotten = await ctx.user.actByName('code.forget', { run: made.run });
  const reopened = await ctx.user.actByName('files.open', { file: copy });
  const again = await ctx.user.actByName('code.forget', { run: made.run });

  expect({
    after: traces.after,
    opened: opened.kind,
    forgotten: forgotten.kind,
    reopened: reopened.kind,
    again: again.kind,
  }).toStrictEqual({
    after: [],
    opened: 'done',
    forgotten: 'done',
    reopened: 'refused',
    again: 'refused',
  });
});

test('it loses what a second run printed once the user forgets the run whose file it read, and keeps its program', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeRun('out/greens.txt', 'kale-marker-3391');

  const second = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat greens.txt\nwrite out/copy.txt copy',
    files: [{ path: 'greens.txt', fileID: first.file }],
  });

  invariant(second.kind === 'done', `the run ended ${second.kind}`);

  const [copy = ''] = ctx.readRanFiles(second.value);

  const traces = await ctx.forgetRunAndReadTraces(first.run, 'kale-marker-3391');
  const opened = await ctx.user.actByName('files.open', { file: copy });
  const payloads = await ctx.readActionPayloads(second.actionID);

  expect({ after: traces.after, opened: opened.kind, payloads }).toStrictEqual({
    after: [],
    opened: 'done',
    payloads: {
      started: { kind: 'present', payload: expect.objectContaining({ input: expect.anything() }) },
      settled: { kind: 'erased', erasedAtMs: expect.any(Number), why: 'forget' },
    },
  });
});

test('it loses the kept stream of a later code run, and no file it wrote, once the user forgets the run whose file it read', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeRun('out/greens.txt', 'kale-marker-3391');

  const later = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat greens.txt\nfill 40000\nwrite out/copy.txt copy',
    files: [{ path: 'greens.txt', fileID: first.file }],
  });

  invariant(later.kind === 'done', `the run ended ${later.kind}`);

  const stream = ctx.readKeptStream(later.value);
  const [copy = ''] = ctx.readRanFiles(later.value);

  await ctx.user.actByName('code.forget', { run: first.run });

  const openedStream = await ctx.user.actByName('files.open', { file: stream });
  const openedCopy = await ctx.user.actByName('files.open', { file: copy });

  expect([openedStream.kind, openedCopy.kind]).toStrictEqual(['refused', 'done']);
});

test('it removes a kept stream that outlasts the message whose file it read once you forget its code run', async () => {
  const ctx = await setupTest();
  const photo = await ctx.sendPhotoToTask('fence');

  const ran = await ctx.task('fence').act('code.run', {
    language: 'bash',
    program: 'fill 40000',
    files: [{ path: 'fence.png', fileID: photo }],
  });

  invariant(ran.kind === 'done', `the run ended ${ran.kind}`);

  const stream = ctx.readKeptStream(ran.value);

  await ctx.forget({ type: 'threads.message', id: 'message-1' });

  const outlasts = await ctx.user.actByName('files.open', { file: stream });

  const forgotten = await ctx.user.actByName('code.forget', {
    run: z.object({ run: z.string() }).parse(ran.value).run,
  });

  const removed = await ctx.user.actByName('files.open', { file: stream });

  expect([outlasts.kind, forgotten.kind, removed.kind]).toStrictEqual(['done', 'done', 'refused']);
});

test('it takes the kept stream of a code run once the user forgets the file it read, then the message that brought the file', async () => {
  const ctx = await setupTest();
  const photo = await ctx.sendPhotoToTask('fence');

  const ran = await ctx.task('fence').act('code.run', {
    language: 'bash',
    program: 'fill 40000\nwrite out/copy.txt copy',
    files: [{ path: 'fence.png', fileID: photo }],
  });

  invariant(ran.kind === 'done', `the run ended ${ran.kind}`);

  const stream = ctx.readKeptStream(ran.value);
  const [copy = ''] = ctx.readRanFiles(ran.value);

  await ctx.forget({ type: 'files.file', id: photo });
  await ctx.forget({ type: 'threads.message', id: 'message-1' });

  const openedStream = await ctx.user.actByName('files.open', { file: stream });
  const openedCopy = await ctx.user.actByName('files.open', { file: copy });

  expect([openedStream.kind, openedCopy.kind]).toStrictEqual(['refused', 'done']);
});

test('it takes the kept stream of the next code run in a chain, and leaves the one after it, once the user forgets the first', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeRun('out/greens.txt', 'kale');

  const second = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat greens.txt\nfill 40000\nwrite out/copy.txt kale',
    files: [{ path: 'greens.txt', fileID: first.file }],
  });

  invariant(second.kind === 'done', `the run ended ${second.kind}`);

  const [copy = ''] = ctx.readRanFiles(second.value);

  const third = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'cat copy.txt\nfill 40000',
    files: [{ path: 'copy.txt', fileID: copy }],
  });

  invariant(third.kind === 'done', `the run ended ${third.kind}`);

  const secondStream = ctx.readKeptStream(second.value);
  const thirdStream = ctx.readKeptStream(third.value);

  await ctx.user.actByName('code.forget', { run: first.run });

  const openedSecond = await ctx.user.actByName('files.open', { file: secondStream });
  const openedCopy = await ctx.user.actByName('files.open', { file: copy });
  const openedThird = await ctx.user.actByName('files.open', { file: thirdStream });
  const payloads = await ctx.readActionPayloads(third.actionID);

  expect({
    secondStream: openedSecond.kind,
    copy: openedCopy.kind,
    thirdStream: openedThird.kind,
    thirdResult: payloads.settled?.kind,
  }).toStrictEqual({
    secondStream: 'refused',
    copy: 'done',
    thirdStream: 'done',
    thirdResult: 'present',
  });
});

test('it leaves nothing of what a program printed once the user forgets only the action that ran it', async () => {
  const ctx = await setupTest();

  const ran = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'echo frost-marker-5528',
  });

  invariant(ran.kind === 'done', `the run ended ${ran.kind}`);

  const traces = await ctx.forgetActionAndReadTraces(ran.actionID, 'frost-marker-5528');

  expect(traces.after).toStrictEqual([]);
});

test('it erases what asked for a forgotten run, and keeps what asked to send one of its files', async () => {
  const ctx = await setupTest();

  const ran = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'write out/leek.txt leek',
  });

  invariant(ran.kind === 'done', `the run ended ${ran.kind}`);

  const [file = ''] = ctx.readRanFiles(ran.value);

  const sent = await ctx.conversation.act('code.send-file', { fileID: file, caption: 'Leeks' });

  invariant('actionID' in sent, 'the send is recorded');

  await ctx.user.actByName('code.forget', {
    run: z.object({ run: z.string() }).parse(ran.value).run,
  });

  const ranPayloads = await ctx.readActionPayloads(ran.actionID);
  const sentPayloads = await ctx.readActionPayloads(sent.actionID);

  expect({
    ran: [ranPayloads.started?.kind, ranPayloads.settled?.kind],
    sent: [sentPayloads.started?.kind, sentPayloads.settled?.kind],
  }).toStrictEqual({ ran: ['erased', 'erased'], sent: ['present', 'erased'] });
});

test('it keeps the record of a send of a file that a run made, once the user forgets a file the run read', async () => {
  const ctx = await setupTest();
  const input = await ctx.writeFile('out/greens.txt', 'kale');

  const ran = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'write out/copy.txt copy',
    files: [{ path: 'greens.txt', fileID: input }],
  });

  invariant(ran.kind === 'done', `the run ended ${ran.kind}`);

  const [copy = ''] = ctx.readRanFiles(ran.value);

  const sent = await ctx.conversation.act('code.send-file', { fileID: copy });

  invariant('actionID' in sent, 'the send is recorded');

  await ctx.forget({ type: 'files.file', id: input });

  const payloads = await ctx.readActionPayloads(sent.actionID);

  expect([payloads.started?.kind, payloads.settled?.kind]).toStrictEqual(['present', 'present']);
});

test('it lists the files of the newest code run first, in the order of their paths, and returns them in that order', async () => {
  const ctx = await setupTest();

  const first = await ctx.conversation.act('code.run', {
    language: 'bash',
    program: 'write out/beans.csv 1\nwrite out/kale.csv 2\nwrite out/leeks.csv 3',
  });

  invariant(first.kind === 'done', `the run ended ${first.kind}`);

  const newest = await ctx.writeRun('out/chard.csv', '4');
  const listed = await ctx.user.actByName('files.list', { limit: 30 });

  const ordered = ctx.readRanFiles(first.value);
  const [beans, kale, leeks] = ordered;

  invariant(
    beans !== undefined && kale !== undefined && leeks !== undefined,
    'the first code run wrote 3 files',
  );

  const facts = {
    mediaType: 'text/csv',
    bytes: 1,
    durationMs: null,
    savedAtMs: 0,
    feature: 'code',
    threadID: 'conversation',
  };

  const firstRun = {
    type: 'code.run',
    id: z.looseObject({ run: z.string() }).parse(first.value).run,
  };

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      files: [
        {
          ...facts,
          file: newest.file,
          name: 'chard.csv',
          madeWith: { type: 'code.run', id: newest.run },
        },
        { ...facts, file: beans, name: 'beans.csv', madeWith: firstRun },
        { ...facts, file: kale, name: 'kale.csv', madeWith: firstRun },
        { ...facts, file: leeks, name: 'leeks.csv', madeWith: firstRun },
      ],
      next: null,
    },
    sources: [
      { type: 'files.file', id: newest.file },
      { type: 'code.run', id: newest.run },
      { type: 'files.file', id: beans },
      firstRun,
      { type: 'files.file', id: kale },
      { type: 'files.file', id: leeks },
    ],
  });
});

test('it says which of the files it is asked about were sent to you', async () => {
  const ctx = await setupTest();
  const sent = await ctx.writeFile('out/leek.txt', 'leek');
  const unsent = await ctx.writeFile('out/kale.txt', 'kale');
  const gone = await ctx.writeFile('out/chard.txt', 'chard');
  const picture = await ctx.paint();

  await ctx.conversation.act('code.send-file', { fileID: sent, caption: 'Leeks' });
  await ctx.conversation.act('code.send-file', { fileID: sent });
  await ctx.conversation.act('code.send-file', { fileID: picture });
  await ctx.forget({ type: 'files.file', id: gone });

  const read = await ctx.readSent(ctx.user, [unsent, sent, gone, picture]);

  expect(read).toStrictEqual([sent, picture]);
});

test('it marks no file that the conversation did not take', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/leek.txt', 'leek');

  await ctx.endConversation();
  await ctx.conversation.act('code.send-file', { fileID: file });

  const read = await ctx.readSent(ctx.user, [file]);

  expect(read).toStrictEqual([]);
});

test('it keeps the mark of a sent file after a rebuild of its tables from the log', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeFile('out/leek.txt', 'leek');

  await ctx.conversation.act('code.send-file', { fileID: file });

  const user = await ctx.rebuildForUser();
  const read = await ctx.readSent(user, [file]);

  expect(read).toStrictEqual([file]);
});

test('it drops the mark of a sent file with its code run, live and after a rebuild', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeRun('out/leek.txt', 'leek');

  await ctx.conversation.act('code.send-file', { fileID: written.file });
  await ctx.user.actByName('code.forget', { run: written.run });

  const live = await ctx.readSent(ctx.user, [written.file]);
  const user = await ctx.rebuildForUser();
  const rebuilt = await ctx.readSent(user, [written.file]);

  expect([live, rebuilt]).toStrictEqual([[], []]);
});

test('it drops the mark of a sent file that no code run wrote once you forget the file, live and after a rebuild', async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint();

  await ctx.conversation.act('code.send-file', { fileID: picture });
  await ctx.forget({ type: 'files.file', id: picture });

  const live = await ctx.readSent(ctx.user, [picture]);
  const user = await ctx.rebuildForUser();
  const rebuilt = await ctx.readSent(user, [picture]);

  expect([live, rebuilt]).toStrictEqual([[], []]);
});
