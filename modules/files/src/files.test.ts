import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { field } from '@heynixie/kernel';
import type { Actor, Ruling, SubjectRef, WiredTx } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { files } from './files.ts';
import { createStoreStorage } from './storage/create-store-storage.ts';
import { addCameraData } from './test-utils/add-camera-data.ts';
import { addEXIFSegment } from './test-utils/add-exif-segment.ts';
import { buildFLACBytes } from './test-utils/build-flac-bytes.ts';
import { buildMP4Bytes } from './test-utils/build-mp4-bytes.ts';
import { buildOpusBytes } from './test-utils/build-opus-bytes.ts';
import { buildPNGHeader } from './test-utils/build-png-header.ts';
import { encodeTestPicture } from './test-utils/encode-test-picture.ts';
import { PNG, createOutsideStorage, createShed, readStoredFiles } from './test-utils/index.ts';
import type { StorageMoment } from './test-utils/index.ts';
import type { FileStorage, NewFile, StagedFile } from './types.ts';

async function setupTest(workers: 'running' | 'manual' = 'manual') {
  const user: Actor = { id: 'user', label: 'you' };
  const assistant: Actor = { id: 'assistant', label: 'the assistant' };

  // An agent added beside the installed actors, whose lifetime is in the cause of all its work.
  const scout: Actor = { id: 'scout', label: 'Scout' };
  const outside = createOutsideStorage();

  const asks = new Set<string>();

  // Runs when the shed has staged a picture.
  const moments: { at: () => Promise<void> } = { at: () => Promise.resolve() };
  const dead = Promise.withResolvers<never>();

  // It is rejected at each restart, whether or not anything waits on it.
  void Promise.allSettled([dead.promise]);

  // Opened on the store of the host that runs, since a crash leaves its store to the next host.
  const place: { open: () => FileStorage } = { open: () => outside.storage };

  const createParts = () => ({
    shed: createShed({ at: () => moments.at() }),
    service: files.create({
      storage: {
        get isInStore() {
          return place.open().isInStore;
        },
        write: (id, sealed) => place.open().write(id, sealed),
        read: (id) => place.open().read(id),
        remove: (id) => place.open().remove(id),
      },
      userID: user.id,
      threadType: 'desk.thread',
      pickSharedThread: (threadID) => (threadID === 'home/corner' ? 'home' : null),
      scrubBytes: (bytes) => bytes,
      uploads: [
        { types: ['image/png', 'image/jpeg'], maxBytes: 25 * 1024 * 1024, maxPerMessage: 2 },
        { types: ['image/webp'], maxBytes: 25 * 1024 * 1024, maxPerMessage: 1 },
        {
          types: ['audio/mpeg', 'audio/flac', 'audio/ogg'],
          maxBytes: 50 * 1024 * 1024,
          maxPerMessage: 1,
          maxDurationMs: 20 * 60 * 1000,
        },
      ],
    }),
    threadOwner: buildSubjectsService('desk', ['thread', 'agent', 'grant', 'session']),
  });

  const current = { parts: createParts() };

  const first = await startTestHost({
    features: [current.parts.shed.feature],
    services: [current.parts.service, current.parts.threadOwner],
    actors: [user, assistant],
    findActor: (actorID) =>
      actorID === scout.id
        ? { state: 'active', actor: scout, lifetime: { type: 'desk.agent', id: scout.id } }
        : { state: 'missing' },
    workers,
    policy: (_wired, input) => {
      const ruling: Ruling =
        input.check.kind === 'new' && asks.has(input.operation)
          ? { kind: 'ask', reason: { text: 'asks', credits: [] } }
          : { kind: 'allow', reason: { text: 'fine', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  const running = { host: first };

  const endHost = (end: 'restart' | 'crash') => {
    current.parts = createParts();
    moments.at = () => Promise.resolve();
    outside.at = () => Promise.resolve();

    return running.host[end](
      [current.parts.shed.feature],
      [current.parts.service, current.parts.threadOwner],
    );
  };

  const capabilityOf = (actor: Actor, cause: readonly SubjectRef[]) =>
    running.host.host.capability(
      actor,
      [
        'shed.paint',
        'shed.order',
        'shed.hang',
        'shed.look',
        'files.open',
        'files.upload',
        'kernel.forget',
        'kernel.questions',
        'kernel.answer',
      ],
      { cause },
    );

  const actAs = (actor: Actor, cause: readonly SubjectRef[], operation: string, input: unknown) =>
    capabilityOf(actor, cause).actByName(operation, input);

  const inThread = (threadID: string, operation: string, input: unknown) =>
    actAs(assistant, [{ type: 'desk.thread', id: threadID }], operation, input);

  const givenFile = field.file();
  const given = z.toJSONSchema(z.object({ files: z.array(givenFile) }));

  return {
    outside,
    asks,
    moments,
    user,
    assistant,
    scout,
    actAs,
    inThread,

    // The cause the kernel gives the actor's work, with what it adds to the subjects given.
    readCause: (actor: Actor, cause: readonly SubjectRef[]) => capabilityOf(actor, cause).cause,

    // Makes room for an upload of the actor's work, puts its bytes, and returns its file ID.
    uploadAs: async (actor: Actor, cause: readonly SubjectRef[], bytes: Uint8Array) => {
      const made = await actAs(actor, cause, 'files.upload', {
        mediaType: 'image/png',
        bytes: bytes.length,
      });

      invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

      const fileID = z.object({ file: z.string() }).parse(made.value).file;

      const written = await current.parts.service.web.writeUpload(fileID, {
        name: 'robin.png',
        bytes,
      });

      invariant(written.kind === 'stored', `the bytes ended ${written.kind}`);

      return fileID;
    },

    // Makes room for an upload of yours, and returns its file ID.
    startUpload: async (mediaType: string, byteCount: number) => {
      const made = await actAs(user, [], 'files.upload', { mediaType, bytes: byteCount });

      invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

      return z.object({ file: z.string() }).parse(made.value).file;
    },
    paint: async (threadID: string) => {
      const painted = await inThread(threadID, 'shed.paint', { subject: 'beans' });

      invariant(painted.kind === 'done', `painting ended ${JSON.stringify(painted)}`);

      return z.object({ picture: z.string() }).parse(painted.value).picture;
    },
    order: (threadID: string) =>
      capabilityOf(assistant, [{ type: 'desk.thread', id: threadID }]).actByName(
        'shed.order',
        { subject: 'peas' },
        { waitForOutcomeMs: 10_000 },
      ),
    paintOnce: (once: string) =>
      capabilityOf(assistant, [{ type: 'desk.thread', id: 'home' }]).actByName(
        'shed.paint',
        { subject: 'beans' },
        { once },
      ),
    readInfo: async (threadID: string, fileID: string) => {
      const info = await current.parts.shed.files.readInfo(
        {
          action: { actor: assistant, cause: [{ type: 'desk.thread', id: threadID }] },
          read: (work) => running.host.read(current.parts.shed.feature, work),
        },
        fileID,
      );

      return info !== null && 'id' in info ? info : null;
    },
    findPainted: (once: string) =>
      capabilityOf(assistant, [{ type: 'desk.thread', id: 'home' }]).findAction('shed.paint', once),
    writeFile: async (mediaType: string, byteCount: number) => {
      const staged = await current.parts.shed.files.stage({
        name: 'a file',
        mediaType,
        bytes: new Uint8Array(byteCount),
      });

      const saved = await running.host.host.writePorts((wired) =>
        current.parts.shed.files.save(wired, staged, {}),
      );

      return saved.id;
    },

    // Stages a feature's file and saves it, and returns what the save says of it.
    writeStaged: async (file: NewFile) => {
      const staged = await current.parts.shed.files.stage(file);

      return running.host.host.writePorts((wired) =>
        current.parts.shed.files.save(wired, staged, {}),
      );
    },
    stagePicture: () =>
      current.parts.shed.files.stage({ name: 'bean.png', mediaType: 'image/png', bytes: PNG }),
    writeSavedTwice: (staged: StagedFile) =>
      running.host.host.writePorts(async (wired: WiredTx) => {
        await current.parts.shed.files.save(wired, staged, {});
        await current.parts.shed.files.save(wired, staged, {});
      }),
    readQuestion: async (actionID: string) => {
      const listed = await capabilityOf(user, []).act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions read');

      const question = listed.value.find((entry) => entry.actionID === actionID);

      invariant(question?.description.kind === 'drawn', 'the card was drawn');

      return { questionID: question.id, seenDescriptionVersion: question.description.version };
    },
    useOwnStore: () => {
      place.open = () => {
        const inside = createStoreStorage(running.host.store);

        return {
          isInStore: true,
          read: inside.read,
          write: async (id, sealed) => {
            await outside.at('put', id);
            await inside.write(id, sealed);
            await outside.at('stored', id);
          },
          remove: async (id) => {
            await outside.at('remove', id);
            await inside.remove(id);
            await outside.at('removed', id);
          },
        };
      };
    },
    useOutsideStorage: () => {
      place.open = () => outside.storage;
    },

    readKept: async () => {
      const stored = await readStoredFiles(running.host.store);

      return { files: stored.files, bytes: stored.contents + outside.held.size };
    },
    get host() {
      return running.host;
    },
    get service() {
      return current.parts.service;
    },
    cleanUp: () => running.host.runWorker('files.clean-up'),

    // Takes the store's one turn and keeps it until released, so the work queued behind waits.
    holdStore: () => {
      const entered = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();

      const held = running.host.store.withReadTransaction(async () => {
        entered.resolve();

        await gate.promise;
      });

      return {
        entered: entered.promise,
        release: () => {
          gate.resolve();

          return held;
        },
      };
    },

    // Runs every task already queued, so work that waits on nothing outside parks where it next waits.
    settle: () =>
      new Promise<void>((resolve) => {
        setImmediate(resolve);
      }),
    restart: async () => {
      const restarting = endHost('restart');

      // The old host can write nothing now, so what was cut can end without changing anything.
      dead.reject(new Error('the process died'));

      running.host = await restarting;
    },

    // What was cut stays unanswered, since a killed process runs nothing more.
    crash: async () => {
      running.host = await endHost('crash');
    },

    // Starts nixie again, and keeps the first remove waiting until released.
    restartHoldingRemove: async () => {
      const removed: string[] = [];
      const reached = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();
      const restarting = endHost('restart');

      outside.at = async (moment, id) => {
        if (moment === 'remove') {
          removed.push(id);
          reached.resolve();

          await gate.promise;
        }
      };

      running.host = await restarting;

      await reached.promise;

      return { removed, release: gate.resolve };
    },

    cutAt: (moment: StorageMoment | 'before-save') => {
      const reached = Promise.withResolvers<void>();

      const stopAt = (at: StorageMoment | 'before-save'): Promise<void> => {
        if (at !== moment) {
          return Promise.resolve();
        }

        reached.resolve();

        return dead.promise;
      };

      outside.at = stopAt;
      moments.at = () => stopAt('before-save');

      return reached.promise;
    },
    giveAs: (actor: Actor, cause: readonly SubjectRef[], fileIDs: readonly string[]) =>
      running.host.host.writePorts((wired) =>
        current.parts.service.give(wired, {
          schema: given,
          value: { files: fileIDs },
          threadID: 'home',
          message: { type: 'shed.sitting', id: 'message-home' },
          from: { kind: 'action', action: { actor, cause } },
        }),
      ),
    give: (from: string, threadID: string, fileIDs: readonly string[]) =>
      running.host.host.writePorts((wired) =>
        current.parts.service.give(wired, {
          schema: given,
          value: { files: fileIDs },
          threadID,
          message: { type: 'shed.sitting', id: `message-${threadID}` },
          from: { kind: 'thread', threadID: from },
        }),
      ),
    givePartly: (from: string, threadID: string, fileIDs: readonly string[]) =>
      running.host.host.writePorts((wired) =>
        current.parts.service.give(wired, {
          schema: given,
          value: { files: fileIDs },
          threadID,
          message: { type: 'shed.sitting', id: `message-${threadID}` },
          from: { kind: 'thread', threadID: from },
          isPartial: true,
        }),
      ),
    giveValue: (from: string, threadID: string, schema: z.ZodType, value: unknown) =>
      running.host.host.writePorts((wired) =>
        current.parts.service.give(wired, {
          schema: z.toJSONSchema(schema),
          value,
          threadID,
          message: { type: 'shed.sitting', id: `message-${threadID}` },
          from: { kind: 'thread', threadID: from },
        }),
      ),
    forgetFirstSitting: async () => {
      const sitting = await running.host.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('subject_id')
          .where('kind', '=', 'shed.sat')
          .executeTakeFirstOrThrow(),
      );

      return running.host.host.writePorts((wired) =>
        current.parts.shed.forget(wired, sitting.subject_id),
      );
    },
  };
}

test("it opens a thread's files to a thread that shares them, and none of that one's to it", async () => {
  const ctx = await setupTest();
  const atHome = await ctx.paint('home');
  const inCorner = await ctx.paint('home/corner');
  const shared = await ctx.inThread('home/corner', 'files.open', { file: atHome });
  const back = await ctx.inThread('home', 'files.open', { file: inCorner });
  const elsewhere = await ctx.inThread('shed', 'files.open', { file: atHome });

  expect([shared.kind, back.kind, elsewhere.kind]).toStrictEqual(['done', 'refused', 'refused']);
});

test('it opens a picture to the thread that made it, with the bytes sealed outside', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');
  const looked = await ctx.inThread('home', 'shed.look', { file: fileID });

  expect(looked).toMatchObject({ kind: 'done', value: { name: 'beans.png', starts: '504e47' } });

  expect({
    count: ctx.outside.held.size,
    holdsPicture: Buffer.from(ctx.outside.held.get(fileID) ?? []).includes(PNG),
  }).toStrictEqual({ count: 1, holdsPicture: false });
});

test('it opens a picture from its own store, with nothing outside', async () => {
  const ctx = await setupTest();

  ctx.useOwnStore();

  const fileID = await ctx.paint('home');
  const looked = await ctx.inThread('home', 'shed.look', { file: fileID });

  expect(looked).toMatchObject({ kind: 'done', value: { name: 'beans.png' } });
  expect(ctx.outside.held.size).toBe(0);
});

test('it gives the thread that made a file its facts, with its size, and reads none of its bytes', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');

  const storageSteps: string[] = [];

  ctx.outside.at = (moment, id) => {
    storageSteps.push(`${moment} ${id}`);

    return Promise.resolve();
  };

  const info = await ctx.readInfo('home', fileID);

  expect({ info, storageSteps }).toStrictEqual({
    info: { id: fileID, name: 'beans.png', mediaType: 'image/png', bytes: 8, durationMs: null },
    storageSteps: [],
  });
});

test('it gives no facts of a file to a thread that only learned the ID', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');
  const info = await ctx.readInfo('task', fileID);

  expect(info).toBeNull();
});

test('it refuses a thread that only learned the ID, before anyone is asked', async () => {
  const ctx = await setupTest();

  ctx.asks.add('shed.look');

  const fileID = await ctx.paint('home');
  const looked = await ctx.inThread('task', 'shed.look', { file: fileID });

  expect(looked).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: ['file'],
        message:
          'no file you can open has this ID; check the ID, or ask for the file to be uploaded again',
      },
    ],
  });
});

test('it gives a file a task made to the task alone, though the conversation started the task', async () => {
  const ctx = await setupTest();

  const painted = await ctx.actAs(
    ctx.assistant,
    [
      { type: 'desk.thread', id: 'home' },
      { type: 'desk.thread', id: 'task' },
    ],
    'shed.paint',
    { subject: 'beans' },
  );

  invariant(painted.kind === 'done', `painting ended ${JSON.stringify(painted)}`);

  const fileID = z.object({ picture: z.string() }).parse(painted.value).picture;

  const inHome = await ctx.inThread('home', 'shed.look', { file: fileID });
  const inTask = await ctx.inThread('task', 'shed.look', { file: fileID });

  expect([inHome.kind, inTask.kind]).toStrictEqual(['invalid', 'done']);
});

test('it holds a file inside a list to its field, for an operation that checks nothing', async () => {
  const ctx = await setupTest();

  const stored = [
    await ctx.writeFile('image/png', 64),
    await ctx.writeFile('image/png', 65),
    await ctx.writeFile('text/plain', 8),
  ];

  const hung = await ctx.actAs(ctx.user, [], 'shed.hang', {
    pictures: stored.map((file) => ({ file })),
  });

  expect(hung).toStrictEqual({
    kind: 'invalid',
    issues: [
      { path: ['pictures', 1, 'file'], message: 'the file is 65 bytes, over the limit of 64' },
      { path: ['pictures', 2, 'file'], message: 'the file is text/plain; give image/*' },
    ],
  });
});

test('it holds a file that you put in as you approve to the same limit, and runs nothing', async () => {
  const ctx = await setupTest();

  ctx.asks.add('shed.hang');

  const small = await ctx.writeFile('image/png', 8);
  const large = await ctx.writeFile('image/png', 65);
  const asked = await ctx.actAs(ctx.user, [], 'shed.hang', { pictures: [{ file: small }] });

  invariant(asked.kind === 'asked', `hanging ended ${JSON.stringify(asked)}`);

  const question = await ctx.readQuestion(asked.actionID);

  const answered = await ctx.actAs(ctx.user, [], 'kernel.answer', {
    ...question,
    choice: 'approve',
    edits: [{ path: ['pictures', 0, 'file'], value: large }],
  });

  expect(answered).toMatchObject({
    kind: 'done',
    value: {
      kind: 'invalid-edit',
      issues: [
        { path: ['pictures', 0, 'file'], message: 'the file is 65 bytes, over the limit of 64' },
      ],
    },
  });
});

test('it will not let a thread that only learned the ID hand the file to itself', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');
  const refused = await ctx.give('task', 'task', [fileID]);
  const looked = await ctx.inThread('task', 'shed.look', { file: fileID });

  expect({ refused, looked: looked.kind }).toStrictEqual({
    refused: { kind: 'no-file', fileID },
    looked: 'invalid',
  });
});

test('it opens a file to the thread it was given to', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');
  const refused = await ctx.give('home', 'task', [fileID]);
  const looked = await ctx.inThread('task', 'shed.look', { file: fileID });

  expect({ refused, kind: looked.kind }).toStrictEqual({ refused: null, kind: 'done' });
});

test('it gives none of a message when the sender may not open one of its files', async () => {
  const ctx = await setupTest();
  const mine = await ctx.paint('home');
  const theirs = await ctx.paint('task');
  const refused = await ctx.give('home', 'other', [mine, theirs]);
  const looked = await ctx.inThread('other', 'shed.look', { file: mine });

  expect({ refused, kind: looked.kind }).toStrictEqual({
    refused: { kind: 'no-file', fileID: theirs },
    kind: 'invalid',
  });
});

test('#give opens each file that the schema marks in the value to the thread', async () => {
  const ctx = await setupTest();
  const cover = await ctx.paint('home');
  const inside = await ctx.paint('home');

  const page = z.object({ label: z.string(), picture: field.file().exactOptional() });
  const schema = z.object({ cover: field.file(), pages: z.array(page) });

  const refused = await ctx.giveValue('home', 'task', schema, {
    cover,
    pages: [{ label: 'seeds' }, { label: 'beds', picture: inside }],
  });

  const shown = [await ctx.readInfo('task', cover), await ctx.readInfo('task', inside)];

  expect({ refused, shown: shown.map((info) => info?.id) }).toStrictEqual({
    refused: null,
    shown: [cover, inside],
  });
});

test('#give gives none of a value when the sender may not open one of its files', async () => {
  const ctx = await setupTest();
  const mine = await ctx.paint('home');
  const theirs = await ctx.paint('task');

  const schema = z.object({ pictures: z.array(field.file()) });

  const refused = await ctx.giveValue('home', 'other', schema, { pictures: [mine, theirs] });
  const info = await ctx.readInfo('other', mine);

  expect({ refused, info }).toStrictEqual({
    refused: { kind: 'no-file', fileID: theirs },
    info: null,
  });
});

test('#give takes a link in a field that takes a link or a file, and still gives a file there', async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint('home');

  const cover = z.union([z.url(), field.file()]);
  const schema = z.object({ covers: z.array(cover) });

  const refused = await ctx.giveValue('home', 'task', schema, {
    covers: ['https://example.com/bed.png', picture],
  });

  const info = await ctx.readInfo('task', picture);

  expect({ refused, id: info?.id }).toStrictEqual({ refused: null, id: picture });
});

test('#give gives the rest of a partial request when a file has gone or the sender may not open one', async () => {
  const ctx = await setupTest();
  const mine = await ctx.paint('home');
  const theirs = await ctx.paint('task');
  const refused = await ctx.givePartly('home', 'other', ['no-such-file', theirs, mine]);

  const shown = [await ctx.readInfo('other', theirs), await ctx.readInfo('other', mine)];

  expect({ refused, shown: shown.map((info) => info?.id ?? null) }).toStrictEqual({
    refused: null,
    shown: [null, mine],
  });
});

test('#give gives nothing for a value that leaves its file out, and takes an unmarked ID as words', async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint('home');

  const schema = z.object({ words: z.string(), picture: field.file().exactOptional() });

  const refused = await ctx.giveValue('home', 'task', schema, { words: picture });
  const info = await ctx.readInfo('task', picture);

  expect({ refused, info }).toStrictEqual({ refused: null, info: null });
});

test('it will not let another session claim an upload', async () => {
  const ctx = await setupTest();

  const phone = [{ type: 'desk.thread', id: 'phone' }];
  const laptop = [{ type: 'desk.thread', id: 'laptop' }];

  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

  const made = await ctx.actAs(ctx.user, phone, 'files.upload', {
    mediaType: 'image/png',
    bytes: picture.length,
  });

  invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

  const file = z.object({ file: z.string() }).parse(made.value).file;

  await ctx.service.web.writeUpload(file, { name: 'robin.png', bytes: picture });

  const refused = await ctx.giveAs(ctx.user, laptop, [file]);

  expect(refused).toStrictEqual({ kind: 'no-file', fileID: file });
});

test('it keeps an upload that a send started to store when a later send of wrong bytes is refused', async () => {
  const ctx = await setupTest();

  const flac = buildFLACBytes({ sampleRate: 44_100, samples: 90 * 44_100 });

  const file = await ctx.startUpload('audio/flac', flac.length);

  const hold = ctx.holdStore();

  await hold.entered;

  const whole = ctx.service.web.writeUpload(file, { name: 'robin.flac', bytes: flac });

  await ctx.settle();

  const short = ctx.service.web.writeUpload(file, { name: 'robin.flac', bytes: flac.subarray(1) });

  await ctx.settle();
  await hold.release();

  const results = await Promise.all([whole, short]);
  const given = await ctx.giveAs(ctx.user, [], [file]);

  expect({ results, given }).toStrictEqual({
    results: [{ kind: 'stored' }, { kind: 'not-what-it-said' }],
    given: null,
  });
});

test('it counts saved uploads against the rule that took them, past its most per message', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

  const writeSavedUpload = async (name: string) => {
    const file = await ctx.startUpload('image/png', picture.length);

    await ctx.service.web.writeUpload(file, { name, bytes: picture });
    await ctx.giveAs(ctx.user, [], [file]);

    return file;
  };

  const robin = await writeSavedUpload('robin.png');
  const wren = await writeSavedUpload('wren.png');
  const finch = await writeSavedUpload('finch.png');
  const given = await ctx.giveAs(ctx.user, [], [robin, wren, finch]);

  expect(given).toStrictEqual({ kind: 'too-many-files', fileID: finch });
});

test('it opens any file to the user', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('task');
  const opened = await ctx.actAs(ctx.user, [], 'files.open', { file: fileID });

  expect(opened).toMatchObject({
    kind: 'done',
    value: { name: 'beans.png', mediaType: 'image/png', bytes: 8 },
  });
});

test('it names a file by its name and type on the card that shows it', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');

  const facts = await ctx.host.host.readPorts((wired) =>
    ctx.service.readFileFacts(wired, { type: 'files.file', id: fileID }),
  );

  expect(facts).toStrictEqual({ name: 'beans.png', type: 'image/png' });
});

test('it names a fresh upload by its name and type on the card of the post that holds it', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const file = await ctx.startUpload('image/png', picture.length);

  await ctx.service.web.writeUpload(file, { name: 'robin.png', bytes: picture });

  const facts = await ctx.host.host.readPorts((wired) =>
    ctx.service.readFileFacts(wired, { type: 'files.file', id: file }),
  );

  expect(facts).toStrictEqual({ name: 'robin.png', type: 'image/png' });
});

test('it saves a picture that a send got, for the thread that asked', async () => {
  const ctx = await setupTest();
  const ordered = await ctx.order('home');

  invariant(ordered.kind === 'done', `the order ended ${JSON.stringify(ordered)}`);

  const file = z.object({ picture: z.string() }).parse(ordered.value).picture;

  const looked = await ctx.inThread('home', 'shed.look', { file });

  expect(looked).toMatchObject({ kind: 'done', value: { name: 'peas.png' } });
});

test('it keeps the file and the result that showed it when its source is forgotten', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');
  const forgot = await ctx.forgetFirstSitting();

  await ctx.cleanUp();

  const opened = await ctx.actAs(ctx.user, [], 'files.open', { file: fileID });

  expect(opened.kind).toBe('done');
  expect(ctx.outside.held.size).toBe(1);
  expect(forgot.erasedEvents).toBe(1);
});

test('it keeps a question about a file when its source is forgotten', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');

  ctx.asks.add('shed.look');

  const asked = await ctx.inThread('home', 'shed.look', { file: fileID });
  const forgot = await ctx.forgetFirstSitting();

  expect({ asked: asked.kind, erased: forgot.erasedEvents }).toStrictEqual({
    asked: 'asked',
    erased: 1,
  });
});

test('it finishes reading a file if its source goes during the read', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');

  ctx.outside.at = async (moment) => {
    if (moment === 'get') {
      await ctx.forgetFirstSitting();
    }
  };

  const looked = await ctx.inThread('home', 'shed.look', { file: fileID });

  expect(looked.kind).toBe('done');
});

test.each([
  ['restart', 'put', 'storage outside nixie', 'useOutsideStorage'],
  ['restart', 'stored', 'storage outside nixie', 'useOutsideStorage'],
  ['restart', 'before-save', 'storage outside nixie', 'useOutsideStorage'],
  ['crash', 'put', 'storage outside nixie', 'useOutsideStorage'],
  ['crash', 'stored', 'storage outside nixie', 'useOutsideStorage'],
  ['crash', 'before-save', 'storage outside nixie', 'useOutsideStorage'],
  ['crash', 'put', "nixie's own store", 'useOwnStore'],
  ['crash', 'stored', "nixie's own store", 'useOwnStore'],
  ['crash', 'before-save', "nixie's own store", 'useOwnStore'],
] as const)(
  'it removes what an action had staged when a %s cut it at %s, with %s',
  async (end, moment, _place, use) => {
    const ctx = await setupTest();

    ctx[use]();

    const reached = ctx.cutAt(moment);

    void ctx.inThread('home', 'shed.paint', { subject: 'beans' });

    await reached;

    await ctx[end]();
    await ctx.cleanUp();

    const rows = await ctx.host.readKindPayloads('files.removed');
    const kept = await ctx.readKept();

    expect({ kept, removed: rows.length }).toStrictEqual({
      kept: { files: [], bytes: 0 },
      removed: 1,
    });
  },
);

test.each([
  { title: 'outside nixie', use: 'useOutsideStorage' },
  { title: "in nixie's own store", use: 'useOwnStore' },
] as const)(
  'it keeps a saved file whole $title through a crash right after its action',
  async (row) => {
    const ctx = await setupTest();

    ctx[row.use]();

    const fileID = await ctx.paint('home');

    await ctx.crash();
    await ctx.cleanUp();

    const read = await ctx.service.readThreadFile.readBytes('home', fileID);
    const kept = await ctx.readKept();

    invariant(read.kind === 'read', `the saved file reads back: ${read.kind}`);

    expect({ bytes: read.bytes, kept }).toStrictEqual({
      bytes: PNG,
      kept: { files: [{ fileID, state: 'saved' }], bytes: 1 },
    });
  },
);

test.each([
  {
    title: 'leaves the bytes outside nixie of a file that a restored copy had staged',
    use: 'useOutsideStorage',
    bytesLeft: 1,
  },
  {
    title: 'removes from its own store the bytes of a file that a restored copy had staged',
    use: 'useOwnStore',
    bytesLeft: 0,
  },
] as const)('it $title', async (row) => {
  const ctx = await setupTest();

  ctx[row.use]();

  const reached = ctx.cutAt('before-save');

  void ctx.inThread('home', 'shed.paint', { subject: 'beans' });

  await reached;

  await ctx.crash();
  await ctx.host.writeRestored({ copyID: 'copy-1', takenAtMs: ctx.host.clock.now() });

  const before = await ctx.readKept();

  await ctx.cleanUp();

  const after = await ctx.readKept();

  expect({ before, after }).toStrictEqual({
    before: { files: [{ fileID: expect.any(String), state: 'staged' }], bytes: 1 },
    after: { files: [], bytes: row.bytesLeft },
  });
});

test.each([
  ['remove', 'storage outside nixie', 'useOutsideStorage'],
  ['removed', 'storage outside nixie', 'useOutsideStorage'],
  ['remove', "nixie's own store", 'useOwnStore'],
  ['removed', "nixie's own store", 'useOwnStore'],
] as const)(
  'it removes forgotten bytes after a crash at %s, with %s',
  async (moment, _place, use) => {
    const ctx = await setupTest();

    ctx[use]();

    const file = await ctx.paint('home');

    await ctx.actAs(ctx.user, [], 'kernel.forget', { subject: { type: 'files.file', id: file } });

    const reached = ctx.cutAt(moment);

    void ctx.cleanUp();

    await reached;

    await ctx.crash();
    await ctx.cleanUp();

    const rows = await ctx.host.readKindPayloads('files.removed');
    const kept = await ctx.readKept();

    expect({ kept, removed: rows.length }).toStrictEqual({
      kept: { files: [], bytes: 0 },
      removed: 1,
    });
  },
);

test.each(['remove', 'removed'] as const)(
  'it removes forgotten bytes after the storage failed at %s and nixie restarted',
  async (moment) => {
    const ctx = await setupTest();
    const file = await ctx.paint('home');

    await ctx.actAs(ctx.user, [], 'kernel.forget', { subject: { type: 'files.file', id: file } });

    ctx.outside.at = (at) =>
      at === moment ? Promise.reject(new Error('the storage is gone')) : Promise.resolve();

    await expect(ctx.cleanUp()).toReject();

    await ctx.restart();
    await ctx.cleanUp();

    const rows = await ctx.host.readKindPayloads('files.removed');

    expect({ held: ctx.outside.held.size, removed: rows.length }).toStrictEqual({
      held: 0,
      removed: 1,
    });
  },
);

test('it removes no other file that a restored copy had staged once nixie begins to stop, and removes it after the next start', async () => {
  const ctx = await setupTest('running');

  ctx.useOwnStore();

  await ctx.stagePicture();
  await ctx.stagePicture();
  await ctx.host.writeRestored({ copyID: 'copy-1', takenAtMs: ctx.host.clock.now() });

  const removing = await ctx.restartHoldingRemove();

  const stopping = ctx.host.host.stop({ graceMs: 30_000 });

  removing.release();

  await stopping;

  const removedAtStop = removing.removed.length;

  const again = await ctx.restartHoldingRemove();

  again.release();

  await waitForQuiet();

  const kept = await ctx.readKept();

  expect({ removedAtStop, removedAfterStart: again.removed.length, kept }).toStrictEqual({
    removedAtStop: 1,
    removedAfterStart: 1,
    kept: { files: [], bytes: 0 },
  });
});

test('it leaves a staged file alone while its action goes on', async () => {
  const ctx = await setupTest();

  const resume = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();

  ctx.moments.at = () => {
    reached.resolve();

    return resume.promise;
  };

  const painting = ctx.inThread('home', 'shed.paint', { subject: 'beans' });

  await reached.promise;

  await ctx.cleanUp();

  resume.resolve();

  const painted = await painting;

  expect({ kind: painted.kind, held: ctx.outside.held.size }).toStrictEqual({
    kind: 'done',
    held: 1,
  });
});

test('it fails the action, and saves nothing, when the clean-up took a file staged too long ago', async () => {
  const ctx = await setupTest();

  ctx.moments.at = async () => {
    ctx.host.clock.advance(2 * 60 * 60 * 1000);

    await ctx.cleanUp();
  };

  const painted = await ctx.inThread('home', 'shed.paint', { subject: 'beans' });

  expect({ kind: painted.kind, held: ctx.outside.held.size }).toStrictEqual({
    kind: 'failed',
    held: 0,
  });
});

test('it refuses the bytes of an upload that the clean-up drops after deciding to, and keeps none', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const file = await ctx.startUpload('image/png', picture.length);

  const put = Promise.withResolvers<void>();

  ctx.outside.at = (moment) => (moment === 'put' ? put.promise : Promise.resolve());

  ctx.host.clock.advance(2 * 60 * 60 * 1000);

  // The clean-up reads twice, then drops: one hold before each step parks it at its drop.
  const first = ctx.holdStore();

  await first.entered;

  const cleaning = ctx.cleanUp();

  await ctx.settle();

  void first.release();
  const second = ctx.holdStore();

  await second.entered;

  await ctx.settle();

  void second.release();
  const third = ctx.holdStore();

  await third.entered;

  await ctx.settle();

  const writing = ctx.service.web.writeUpload(file, { name: 'bean.png', bytes: picture });

  await ctx.settle();
  await third.release();

  await cleaning;

  put.resolve();

  const result = await writing;

  await ctx.cleanUp();

  expect({ result, bytes: ctx.outside.held.size }).toStrictEqual({
    result: { kind: 'no-upload' },
    bytes: 0,
  });
});

test('it removes the bytes of an upload whose time ran out while they were put, once they are put', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const file = await ctx.startUpload('image/png', picture.length);

  const resume = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();

  ctx.outside.at = (moment) => {
    if (moment !== 'put') {
      return Promise.resolve();
    }

    reached.resolve();

    return resume.promise;
  };

  const writing = ctx.service.web.writeUpload(file, { name: 'bean.png', bytes: picture });

  await reached.promise;

  ctx.host.clock.advance(2 * 60 * 60 * 1000);

  await ctx.cleanUp();

  resume.resolve();

  await writing;

  await ctx.cleanUp();

  expect(ctx.outside.held.size).toBe(0);
});

test('it saves a file whose bytes were still being put when its time ran out', async () => {
  const ctx = await setupTest();

  const resume = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();

  ctx.outside.at = (moment) => {
    if (moment !== 'put') {
      return Promise.resolve();
    }

    reached.resolve();

    return resume.promise;
  };

  const painting = ctx.inThread('home', 'shed.paint', { subject: 'beans' });

  await reached.promise;

  ctx.host.clock.advance(2 * 60 * 60 * 1000);

  await ctx.cleanUp();

  resume.resolve();

  const painted = await painting;

  expect({ kind: painted.kind, held: ctx.outside.held.size }).toStrictEqual({
    kind: 'done',
    held: 1,
  });
});

test('it answers that a file is gone when the storage lost its bytes', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');

  ctx.outside.held.clear();

  const looked = await ctx.inThread('home', 'shed.look', { file: fileID });

  expect(looked).toMatchObject({ kind: 'refused', refusal: { kind: 'gone' } });
});

test('it will not open bytes that were swapped with another file', async () => {
  const ctx = await setupTest();
  const first = await ctx.paint('home');
  const second = await ctx.paint('home');

  ctx.outside.held.set(first, ctx.outside.held.get(second) ?? PNG);

  const read = await ctx.service.web.readOpened(first);

  expect(read).toMatchObject({ kind: 'damaged' });
});

test('it saves one picture when an action is repeated under its key', async () => {
  const ctx = await setupTest();
  const first = await ctx.paintOnce('turn-4');
  const repeat = await ctx.paintOnce('turn-4');
  const found = await ctx.findPainted('turn-4');

  expect(first.kind).toBe('done');
  expect([repeat, found]).toStrictEqual([first, first]);
  expect(ctx.outside.held.size).toBe(1);
});

test('it stages the bytes as they were when staging began, though the caller grows them during the write', async () => {
  const ctx = await setupTest();

  const buffer = new ArrayBuffer(4, { maxByteLength: 16 });

  new Uint8Array(buffer).set([1, 2, 3, 4]);

  const saving = ctx.writeStaged({
    name: 'beds.bin',
    mediaType: 'application/octet-stream',
    bytes: new Uint8Array(buffer),
  });

  buffer.resize(7);

  const saved = await saving;
  const read = await ctx.service.web.readOpened(saved.id);

  invariant(read.kind === 'read', `the staged file reads back: ${read.kind}`);

  expect({ size: read.file.bytes, bytes: read.bytes }).toStrictEqual({
    size: 4,
    bytes: new Uint8Array([1, 2, 3, 4]),
  });
});

test('it saves a staged file once', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stagePicture();

  await expect(ctx.writeSavedTwice(staged)).toReject();
});

test('it stores an uploaded photo of over 12 MB shrunk to 1568 pixels on its long edge, with no location', async () => {
  const ctx = await setupTest();
  const jpeg = await encodeTestPicture({ width: 3000, height: 2250 }, 'jpeg');

  const located = addEXIFSegment(jpeg, { orientation: 1, note: 'lat 51.5 long -0.12' });
  const photo = addCameraData(located, 12_000_000);

  const file = await ctx.startUpload('image/jpeg', photo.length);
  const written = await ctx.service.web.writeUpload(file, { name: 'allotment.jpg', bytes: photo });

  await ctx.giveAs(ctx.user, [], [file]);

  const read = await ctx.service.readThreadFile.readBytes('home', file);

  invariant(read.kind === 'read', `the photo read as ${read.kind}`);

  expect(written).toStrictEqual({ kind: 'stored' });

  expect({
    file: read.file,
    size: await new Bun.Image(read.bytes).metadata(),
    hasLocation: Buffer.from(read.bytes).includes('lat 51.5'),
  }).toStrictEqual({
    file: {
      id: file,
      name: 'allotment.jpg',
      mediaType: 'image/jpeg',
      bytes: read.bytes.byteLength,
      durationMs: null,
    },
    size: { width: 1568, height: 1176, format: 'jpeg' },
    hasLocation: false,
  });
});

test('it refuses an uploaded webp that says it is a PNG', async () => {
  const ctx = await setupTest();
  const webp = await encodeTestPicture({ width: 40, height: 30 }, 'webp');
  const file = await ctx.startUpload('image/png', webp.length);
  const refused = await ctx.service.web.writeUpload(file, { name: 'robin.png', bytes: webp });

  expect(refused).toStrictEqual({ kind: 'not-what-it-said' });
});

test('it stores an uploaded photo sent again after the storage failed to put it', async () => {
  const ctx = await setupTest();
  const photo = await encodeTestPicture({ width: 2400, height: 1800 }, 'jpeg');
  const file = await ctx.startUpload('image/jpeg', photo.length);

  ctx.outside.at = (moment) =>
    moment === 'put' ? Promise.reject(new Error('the disk is full')) : Promise.resolve();

  await Promise.allSettled([ctx.service.web.writeUpload(file, { name: 'pond.jpg', bytes: photo })]);

  ctx.outside.at = () => Promise.resolve();

  const written = await ctx.service.web.writeUpload(file, { name: 'pond.jpg', bytes: photo });

  expect(written).toStrictEqual({ kind: 'stored' });
});

test('it stores the bytes of an upload once when they are sent twice at once', async () => {
  const ctx = await setupTest();
  const large = await encodeTestPicture({ width: 3000, height: 2250 }, 'jpeg');
  const small = await encodeTestPicture({ width: 40, height: 30 }, 'jpeg');

  // A JPEG ends at its end marker, so the zeros after it only make both the same length.
  const padded = Uint8Array.from([...small, ...new Uint8Array(large.length - small.length)]);

  const file = await ctx.startUpload('image/jpeg', large.length);

  const puts: string[] = [];

  ctx.outside.at = (moment, id) => {
    if (moment === 'put') {
      puts.push(id);
    }

    return Promise.resolve();
  };

  const written = await Promise.all([
    ctx.service.web.writeUpload(file, { name: 'pond.jpg', bytes: large }),
    ctx.service.web.writeUpload(file, { name: 'pond.jpg', bytes: padded }),
  ]);

  expect({ kinds: written.map((result) => result.kind).toSorted(), puts }).toStrictEqual({
    kinds: ['no-upload', 'stored'],
    puts: [file],
  });
});

test('it counts an uploaded picture against the rule that took it, though it is stored as another type', async () => {
  const ctx = await setupTest();
  const robin = await encodeTestPicture({ width: 40, height: 30 }, 'webp');
  const wren = await encodeTestPicture({ width: 30, height: 40 }, 'webp');
  const first = await ctx.startUpload('image/webp', robin.length);
  const second = await ctx.startUpload('image/webp', wren.length);

  await ctx.service.web.writeUpload(first, { name: 'robin.webp', bytes: robin });
  await ctx.service.web.writeUpload(second, { name: 'wren.webp', bytes: wren });

  const given = await ctx.giveAs(ctx.user, [], [first, second]);

  expect(given).toStrictEqual({ kind: 'too-many-files', fileID: second });
});

test('it counts a saved upload against the rule that took it, though it is stored as another type', async () => {
  const ctx = await setupTest();
  const robin = await encodeTestPicture({ width: 40, height: 30 }, 'webp');
  const wren = await encodeTestPicture({ width: 30, height: 40 }, 'webp');
  const first = await ctx.startUpload('image/webp', robin.length);
  const second = await ctx.startUpload('image/webp', wren.length);

  await ctx.service.web.writeUpload(first, { name: 'robin.webp', bytes: robin });
  await ctx.service.web.writeUpload(second, { name: 'wren.webp', bytes: wren });
  await ctx.giveAs(ctx.user, [], [first]);
  await ctx.giveAs(ctx.user, [], [second]);

  const given = await ctx.giveAs(ctx.user, [], [first, second]);

  expect(given).toStrictEqual({ kind: 'too-many-files', fileID: second });
});

test.each([
  {
    title: 'a header that claims more than 25 million pixels',
    build: () => Promise.resolve(buildPNGHeader({ width: 10_000, height: 8000 })),
  },
  {
    title: 'a header whose pixels never arrive',
    build: () => Promise.resolve(buildPNGHeader({ width: 100, height: 100 })),
  },
])('it refuses an uploaded picture with $title, and keeps none of it', async (row) => {
  const ctx = await setupTest();
  const picture = await row.build();
  const file = await ctx.startUpload('image/png', picture.length);
  const written = await ctx.service.web.writeUpload(file, { name: 'bean.png', bytes: picture });
  const given = await ctx.giveAs(ctx.user, [], [file]);

  expect({ written, given, held: ctx.outside.held.size }).toStrictEqual({
    written: { kind: 'unreadable' },
    given: { kind: 'no-file', fileID: file },
    held: 0,
  });
});

test('it stores an uploaded recording with the type and length its bytes give, whatever the upload said', async () => {
  const ctx = await setupTest();

  const flac = buildFLACBytes({ sampleRate: 44_100, samples: 90 * 44_100 });

  const file = await ctx.startUpload('audio/mpeg', flac.length);

  await ctx.service.web.writeUpload(file, { name: 'robin.mp3', bytes: flac });
  await ctx.giveAs(ctx.user, [], [file]);

  const info = await ctx.service.readThreadFile.readInfo('home', file);

  expect(info).toStrictEqual({
    id: file,
    name: 'robin.mp3',
    mediaType: 'audio/flac',
    bytes: flac.length,
    durationMs: 90_000,
  });
});

test('it takes an uploaded recording of exactly 20 minutes', async () => {
  const ctx = await setupTest();

  const flac = buildFLACBytes({ sampleRate: 44_100, samples: 20 * 60 * 44_100 });

  const file = await ctx.startUpload('audio/flac', flac.length);
  const written = await ctx.service.web.writeUpload(file, { name: 'dawn.flac', bytes: flac });

  expect(written).toStrictEqual({ kind: 'stored' });
});

test.each([
  {
    title: '20 minutes and 1 second',
    bytes: buildOpusBytes({ preSkip: 0, lastGranule: 48_000 * 1201 }),
    type: 'audio/ogg',
  },
  {
    title: '20 minutes and a quarter of a millisecond',
    bytes: buildOpusBytes({ preSkip: 0, lastGranule: 48_000 * 1200 + 12 }),
    type: 'audio/ogg',
  },
  {
    title: '20 minutes and half a second',
    bytes: buildFLACBytes({ sampleRate: 44_100, samples: 1200.5 * 44_100 }),
    type: 'audio/flac',
  },
])('it refuses an uploaded recording of $title as too long', async (row) => {
  const ctx = await setupTest();
  const file = await ctx.startUpload(row.type, row.bytes.length);
  const written = await ctx.service.web.writeUpload(file, { name: 'dusk', bytes: row.bytes });
  const given = await ctx.giveAs(ctx.user, [], [file]);

  expect({ written, given }).toStrictEqual({
    written: { kind: 'too-long', maxDurationMs: 1_200_000 },
    given: { kind: 'no-file', fileID: file },
  });
});

test('it refuses bytes uploaded as a recording that no reader of audio reads', async () => {
  const ctx = await setupTest();

  const bytes = new TextEncoder().encode('<script>alert(1)</script>');

  const file = await ctx.startUpload('audio/mpeg', bytes.length);
  const written = await ctx.service.web.writeUpload(file, { name: 'song.mp3', bytes });

  expect(written).toStrictEqual({ kind: 'unreadable' });
});

test('it refuses an uploaded recording whose bytes are of a type its rule takes none of', async () => {
  const ctx = await setupTest();

  const m4a = buildMP4Bytes({ timescale: 1000, duration: 5000 });

  const file = await ctx.startUpload('audio/mpeg', m4a.length);
  const written = await ctx.service.web.writeUpload(file, { name: 'song.mp3', bytes: m4a });

  expect(written).toStrictEqual({ kind: 'not-what-it-said' });
});

test('it refuses the bytes of an upload nobody made room for', async () => {
  const ctx = await setupTest();

  const written = await ctx.service.web.writeUpload('no-such-file', {
    name: 'robin.png',
    bytes: PNG,
  });

  expect(written).toStrictEqual({ kind: 'no-upload' });
});

test('it stores a recording a feature stages whole, with the type and length its bytes give', async () => {
  const ctx = await setupTest();

  const opus = buildOpusBytes({ preSkip: 312, lastGranule: 48_000 * 20 + 312 });

  const saved = await ctx.writeStaged({ name: 'wren.opus', mediaType: 'audio/mpeg', bytes: opus });

  expect(saved).toStrictEqual({
    id: expect.any(String),
    name: 'wren.opus',
    mediaType: 'audio/ogg',
    bytes: opus.length,
    durationMs: 20_000,
  });
});

test.each([
  { title: 'no type', mediaType: 'application/octet-stream' },
  { title: "Ogg's own type", mediaType: 'application/ogg' },
])(
  'it stores a recording a feature stages with $title, with the type and length its bytes give',
  async (row) => {
    const ctx = await setupTest();

    const opus = buildOpusBytes({ preSkip: 312, lastGranule: 48_000 * 20 + 312 });

    const saved = await ctx.writeStaged({ name: 'wren', mediaType: row.mediaType, bytes: opus });

    expect(saved).toStrictEqual({
      id: expect.any(String),
      name: 'wren',
      mediaType: 'audio/ogg',
      bytes: opus.length,
      durationMs: 20_000,
    });
  },
);

test("it stores a recording a feature stages as MP4's own type, with the type and length its bytes give", async () => {
  const ctx = await setupTest();

  const m4a = buildMP4Bytes({ timescale: 1000, duration: 9000 });

  const saved = await ctx.writeStaged({
    name: 'wren.m4a',
    mediaType: 'application/mp4',
    bytes: m4a,
  });

  expect(saved).toStrictEqual({
    id: expect.any(String),
    name: 'wren.m4a',
    mediaType: 'audio/mp4',
    bytes: m4a.length,
    durationMs: 9000,
  });
});

test('it stores a video a feature stages as a video, though its sound track reads as a recording', async () => {
  const ctx = await setupTest();

  const movie = buildMP4Bytes({ timescale: 1000, duration: 9000, tracks: ['vide', 'soun'] });

  const saved = await ctx.writeStaged({ name: 'nest.mp4', mediaType: 'video/mp4', bytes: movie });

  expect(saved).toStrictEqual({
    id: expect.any(String),
    name: 'nest.mp4',
    mediaType: 'video/mp4',
    bytes: movie.length,
    durationMs: null,
  });
});

test('it stores a file a feature stages with no type as it is, when no reader of audio reads it', async () => {
  const ctx = await setupTest();

  const bytes = new TextEncoder().encode('rows of beans, rows of peas');

  const saved = await ctx.writeStaged({
    name: 'beds',
    mediaType: 'application/octet-stream',
    bytes,
  });

  expect(saved).toStrictEqual({
    id: expect.any(String),
    name: 'beds',
    mediaType: 'application/octet-stream',
    bytes: bytes.length,
    durationMs: null,
  });
});

test('it stores a file a feature stages as a recording, with no length, when no reader of audio reads it', async () => {
  const ctx = await setupTest();

  const bytes = Uint8Array.from([1, 2, 3, 4]);

  const saved = await ctx.writeStaged({ name: 'hum.mp3', mediaType: 'audio/mpeg', bytes });

  expect(saved).toStrictEqual({
    id: expect.any(String),
    name: 'hum.mp3',
    mediaType: 'audio/mpeg',
    bytes: 4,
    durationMs: null,
  });
});

test('it gives no upload to other work of the same added actor, which shares its lifetime', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 1, height: 1 }, 'png');

  const checkA = [{ type: 'desk.thread', id: 'check-a' }];
  const checkB = [{ type: 'desk.thread', id: 'check-b' }];

  const file = await ctx.uploadAs(ctx.scout, checkA, picture);
  const refused = await ctx.giveAs(ctx.scout, ctx.readCause(ctx.scout, checkB), [file]);

  expect(refused).toStrictEqual({ kind: 'no-file', fileID: file });
});

test('it gives an upload to the work of an added actor that sent it, and to you to open', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 1, height: 1 }, 'png');

  const checkA = [{ type: 'desk.thread', id: 'check-a' }];

  const file = await ctx.uploadAs(ctx.scout, checkA, picture);
  const refused = await ctx.giveAs(ctx.scout, ctx.readCause(ctx.scout, checkA), [file]);
  const opened = await ctx.actAs(ctx.user, [], 'files.open', { file });

  expect({ refused, opened: opened.kind }).toStrictEqual({ refused: null, opened: 'done' });
});

test('it answers other work of the same added actor about a fresh upload as about no file', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 1, height: 1 }, 'png');

  const checkA = [{ type: 'desk.thread', id: 'check-a' }];
  const checkB = [{ type: 'desk.thread', id: 'check-b' }];

  const file = await ctx.uploadAs(ctx.scout, checkA, picture);
  const hung = await ctx.actAs(ctx.scout, checkB, 'shed.hang', { pictures: [{ file }] });

  expect(hung).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: ['pictures', 0, 'file'],
        message:
          'no file you can open has this ID; check the ID, or ask for the file to be uploaded again',
      },
    ],
  });
});

test('it answers the work of an added actor that sent a fresh upload with its facts', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 1, height: 1 }, 'png');

  const checkA = [{ type: 'desk.thread', id: 'check-a' }];

  const file = await ctx.uploadAs(ctx.scout, checkA, picture);
  const hung = await ctx.actAs(ctx.scout, checkA, 'shed.hang', { pictures: [{ file }] });

  expect(hung).toStrictEqual({
    kind: 'invalid',
    issues: [
      { path: ['pictures', 0, 'file'], message: 'the file is 70 bytes, over the limit of 64' },
    ],
  });
});

test('it gives no upload to another thread that shares a grant with the one that sent it', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 1, height: 1 }, 'png');

  const grant = { type: 'desk.grant', id: 'errands' };

  const file = await ctx.uploadAs(
    ctx.assistant,
    [{ type: 'desk.thread', id: 'check-a' }, grant],
    picture,
  );

  const refused = await ctx.giveAs(
    ctx.assistant,
    [{ type: 'desk.thread', id: 'check-b' }, grant],
    [file],
  );

  expect(refused).toStrictEqual({ kind: 'no-file', fileID: file });
});

test('it gives no upload of one session to another that shares a grant with it', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 1, height: 1 }, 'png');

  const grant = { type: 'desk.grant', id: 'errands' };

  const file = await ctx.uploadAs(
    ctx.user,
    [{ type: 'desk.session', id: 'phone' }, grant],
    picture,
  );

  const refused = await ctx.giveAs(
    ctx.user,
    [{ type: 'desk.session', id: 'laptop' }, grant],
    [file],
  );

  expect(refused).toStrictEqual({ kind: 'no-file', fileID: file });
});
