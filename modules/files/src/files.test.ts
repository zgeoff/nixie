import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import type { Actor, Ruling, SubjectRef, WiredTx } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { files } from './files.ts';
import { createStoreStorage } from './storage/create-store-storage.ts';
import { PNG, createOutsideStorage, createShed } from './test-utils/index.ts';
import type { FileStorage, StagedFile } from './types.ts';

async function setupTest() {
  const user: Actor = { id: 'user', label: 'you' };
  const assistant: Actor = { id: 'assistant', label: 'the assistant' };
  const outside = createOutsideStorage();

  const asks = new Set<string>();

  // Runs when the shed has staged a picture; set it to a promise that never ends to cut the action.
  const moments: { at: () => Promise<void> } = { at: () => Promise.resolve() };
  const dead = Promise.withResolvers<never>();

  // It is rejected at each restart, whether or not anything waits on it.
  void Promise.allSettled([dead.promise]);
  const place: { storage: FileStorage } = { storage: outside.storage };

  const createParts = () => ({
    shed: createShed({ at: () => moments.at() }),
    service: files.create({
      storage: {
        get isInStore() {
          return place.storage.isInStore;
        },
        write: (id, sealed) => place.storage.write(id, sealed),
        read: (id) => place.storage.read(id),
        remove: (id) => place.storage.remove(id),
      },
      userID: user.id,
      threadType: 'desk.thread',
      uploads: [{ types: ['image/png'], maxBytes: 64, maxPerMessage: 2 }],
    }),
  });

  const threadOwner = buildSubjectsService('desk', ['thread']);
  const current = { parts: createParts() };

  const first = await startTestHost({
    features: [current.parts.shed.feature],
    services: [current.parts.service, threadOwner],
    actors: [user, assistant],
    policy: (_wired, input) => {
      const ruling: Ruling =
        input.check.kind === 'new' && asks.has(input.operation)
          ? { kind: 'ask', reason: { text: 'asks', credits: [] } }
          : { kind: 'allow', reason: { text: 'fine', credits: [] } };

      return Promise.resolve(ruling);
    },
  });

  const running = { host: first };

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
        'kernel.questions',
        'kernel.answer',
      ],
      { cause },
    );

  const actAs = (actor: Actor, cause: readonly SubjectRef[], operation: string, input: unknown) =>
    capabilityOf(actor, cause).actUnchecked(operation, input);

  const inThread = (threadID: string, operation: string, input: unknown) =>
    actAs(assistant, [{ type: 'desk.thread', id: threadID }], operation, input);

  return {
    outside,
    asks,
    moments,
    user,
    assistant,
    actAs,
    inThread,
    paint: async (threadID: string) => {
      const painted = await inThread(threadID, 'shed.paint', { subject: 'beans' });

      invariant(painted.kind === 'done', `painting ended ${JSON.stringify(painted)}`);

      return z.object({ picture: z.string() }).parse(painted.value).picture;
    },
    order: (threadID: string) =>
      capabilityOf(assistant, [{ type: 'desk.thread', id: threadID }]).actUnchecked(
        'shed.order',
        { subject: 'peas' },
        { waitForOutcomeMs: 10_000 },
      ),
    paintOnce: (once: string) =>
      capabilityOf(assistant, [{ type: 'desk.thread', id: 'home' }]).actUnchecked(
        'shed.paint',
        { subject: 'beans' },
        { once },
      ),
    findPainted: (once: string) =>
      capabilityOf(assistant, [{ type: 'desk.thread', id: 'home' }]).findAction('shed.paint', once),
    writeFile: async (mediaType: string, byteCount: number) => {
      const staged = await current.parts.shed.files.stage({
        name: 'a file',
        mediaType,
        bytes: new Uint8Array(byteCount),
      });

      const saved = await running.host.host.writePorts((wired) =>
        current.parts.shed.files.save(wired, staged, { copies: [] }),
      );

      return saved.id;
    },
    stagePicture: () =>
      current.parts.shed.files.stage({ name: 'bean.png', mediaType: 'image/png', bytes: PNG }),
    writeSavedTwice: (staged: StagedFile) =>
      running.host.host.writePorts(async (wired: WiredTx) => {
        await current.parts.shed.files.save(wired, staged, { copies: [] });
        await current.parts.shed.files.save(wired, staged, { copies: [] });
      }),
    readQuestion: async (actionID: string) => {
      const listed = await capabilityOf(user, []).act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the questions read');

      const question = listed.value.find((entry) => entry.actionID === actionID);

      invariant(question?.description.kind === 'drawn', 'the card was drawn');

      return { questionID: question.id, seenDescriptionVersion: question.description.version };
    },
    useOwnStore: () => {
      place.storage = createStoreStorage(running.host.store);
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
      current.parts = createParts();
      moments.at = () => Promise.resolve();
      outside.at = () => Promise.resolve();

      const restarting = running.host.restart(
        [current.parts.shed.feature],
        [current.parts.service, threadOwner],
      );

      // The old host can write nothing now, so what was cut can end without changing anything.
      dead.reject(new Error('the process died'));

      running.host = await restarting;
    },
    cut: (): Promise<void> => dead.promise,
    giveAs: (actor: Actor, cause: readonly SubjectRef[], fileIDs: readonly string[]) =>
      running.host.host.writePorts((wired) =>
        current.parts.service.give(wired, {
          fileIDs,
          threadID: 'home',
          message: { type: 'shed.sitting', id: 'message-home' },
          from: { kind: 'action', action: { actor, cause } },
        }),
      ),
    give: (from: string, threadID: string, fileIDs: readonly string[]) =>
      running.host.host.writePorts((wired) =>
        current.parts.service.give(wired, {
          fileIDs,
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

test('it will not let another session claim an upload', async () => {
  const ctx = await setupTest();

  const phone = [{ type: 'desk.thread', id: 'phone' }];
  const laptop = [{ type: 'desk.thread', id: 'laptop' }];

  const made = await ctx.actAs(ctx.user, phone, 'files.upload', {
    name: 'bean.png',
    mediaType: 'image/png',
    bytes: PNG.length,
  });

  invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

  const file = z.object({ file: z.string() }).parse(made.value).file;

  await ctx.service.web.writeUpload(file, PNG);

  const refused = await ctx.giveAs(ctx.user, laptop, [file]);

  expect(refused).toStrictEqual({ kind: 'no-file', fileID: file });
});

test('it keeps an upload that a send started to store when a later send of wrong bytes is refused', async () => {
  const ctx = await setupTest();

  const made = await ctx.actAs(ctx.user, [], 'files.upload', {
    name: 'bean.png',
    mediaType: 'image/png',
    bytes: PNG.length,
  });

  invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

  const file = z.object({ file: z.string() }).parse(made.value).file;
  const hold = ctx.holdStore();

  await hold.entered;

  const whole = ctx.service.web.writeUpload(file, PNG);

  await ctx.settle();

  const short = ctx.service.web.writeUpload(file, PNG.subarray(1));

  await ctx.settle();
  await hold.release();

  const results = await Promise.all([whole, short]);
  const given = await ctx.giveAs(ctx.user, [], [file]);

  expect({ results, given }).toStrictEqual({ results: ['stored', 'refused'], given: null });
});

test('it counts saved uploads against the rule that took them, past its most per message', async () => {
  const ctx = await setupTest();

  const writeSavedUpload = async (name: string) => {
    const made = await ctx.actAs(ctx.user, [], 'files.upload', {
      name,
      mediaType: 'image/png',
      bytes: PNG.length,
    });

    invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

    const file = z.object({ file: z.string() }).parse(made.value).file;

    await ctx.service.web.writeUpload(file, PNG);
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

  const made = await ctx.actAs(ctx.user, [], 'files.upload', {
    name: 'robin.png',
    mediaType: 'image/png',
    bytes: PNG.length,
  });

  invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

  const file = z.object({ file: z.string() }).parse(made.value).file;

  await ctx.service.web.writeUpload(file, PNG);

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

test('it erases the file and the result that showed it when its source is forgotten', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');
  const forgot = await ctx.forgetFirstSitting();

  await ctx.cleanUp();

  const opened = await ctx.actAs(ctx.user, [], 'files.open', { file: fileID });

  expect(opened).toMatchObject({ kind: 'refused', refusal: { kind: 'no-file' } });

  expect({ held: ctx.outside.held.size, erasedResults: forgot.erasedResults }).toStrictEqual({
    held: 0,
    erasedResults: 1,
  });
});

test('it withdraws the question whose card shows a file that was forgotten', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');

  ctx.asks.add('shed.look');

  const asked = await ctx.inThread('home', 'shed.look', { file: fileID });
  const forgot = await ctx.forgetFirstSitting();

  expect({ asked: asked.kind, withdrawn: forgot.withdrawnQuestions }).toStrictEqual({
    asked: 'asked',
    withdrawn: 1,
  });
});

test('it gives no bytes of a file that was forgotten while they came', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint('home');

  ctx.outside.at = async (moment) => {
    if (moment === 'get') {
      await ctx.forgetFirstSitting();
    }
  };

  const looked = await ctx.inThread('home', 'shed.look', { file: fileID });

  expect(looked).toMatchObject({ kind: 'refused', refusal: { kind: 'gone' } });
});

test.each(['put', 'stored', 'before-save'] as const)(
  'it removes what a process that died at %s had staged',
  async (moment) => {
    const ctx = await setupTest();

    const reached = Promise.withResolvers<void>();

    const stop = (): Promise<void> => {
      reached.resolve();

      return ctx.cut();
    };

    if (moment === 'before-save') {
      ctx.moments.at = stop;
    } else {
      ctx.outside.at = (at) => (at === moment ? stop() : Promise.resolve());
    }

    void ctx.inThread('home', 'shed.paint', { subject: 'beans' });

    await reached.promise;

    await ctx.restart();
    await ctx.cleanUp();

    const rows = await ctx.host.readKindPayloads('files.removed');

    expect({ held: ctx.outside.held.size, removed: rows.length }).toStrictEqual({
      held: 0,
      removed: 1,
    });
  },
);

test.each(['remove', 'removed'] as const)(
  'it removes forgotten bytes after a process died at %s',
  async (moment) => {
    const ctx = await setupTest();

    await ctx.paint('home');
    await ctx.forgetFirstSitting();

    ctx.outside.at = (at) =>
      at === moment ? Promise.reject(new Error('the process died')) : Promise.resolve();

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

  const made = await ctx.actAs(ctx.user, [], 'files.upload', {
    name: 'bean.png',
    mediaType: 'image/png',
    bytes: PNG.length,
  });

  invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

  const file = z.object({ file: z.string() }).parse(made.value).file;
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

  const writing = ctx.service.web.writeUpload(file, PNG);

  await ctx.settle();
  await third.release();

  await cleaning;

  put.resolve();

  const result = await writing;

  await ctx.cleanUp();

  expect({ result, bytes: ctx.outside.held.size }).toStrictEqual({ result: 'refused', bytes: 0 });
});

test('it removes the bytes of an upload whose time ran out while they were put, once they are put', async () => {
  const ctx = await setupTest();

  const made = await ctx.actAs(ctx.user, [], 'files.upload', {
    name: 'bean.png',
    mediaType: 'image/png',
    bytes: PNG.length,
  });

  invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

  const file = z.object({ file: z.string() }).parse(made.value).file;
  const resume = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();

  ctx.outside.at = (moment) => {
    if (moment !== 'put') {
      return Promise.resolve();
    }

    reached.resolve();

    return resume.promise;
  };

  const writing = ctx.service.web.writeUpload(file, PNG);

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

test('it never touches bytes it has no note of', async () => {
  const ctx = await setupTest();

  ctx.outside.held.set('a-later-file', PNG);

  await ctx.cleanUp();

  expect([...ctx.outside.held.keys()]).toStrictEqual(['a-later-file']);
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

test('it saves a staged file once', async () => {
  const ctx = await setupTest();
  const staged = await ctx.stagePicture();

  await expect(ctx.writeSavedTwice(staged)).toReject();
});
