import { expect, onTestFinished, test } from 'bun:test';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ImportRecord } from '@heynixie/events/import';
import { files } from '@heynixie/files';
import { buildFileImport } from '@heynixie/files/import';
import { createOutsideStorage, encodeTestPicture } from '@heynixie/files/test-utils';
import { createImages } from '@heynixie/images';
import { buildImageImportEvents } from '@heynixie/images/import';
import type { ImageImport } from '@heynixie/images/import';
import { allowAll, listOwnerSchemas, openInstallation, startHost } from '@heynixie/kernel';
import type { ScrubPayload, ShortIDs } from '@heynixie/kernel';
import {
  activateImport,
  buildSubjectsService,
  buildTestCapabilities,
  createTestIDs,
  manualClock,
  stageImport,
} from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { buildV1Record, createV1TestSource } from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildV1ImageSQL } from './test-utils/build-v1-image-sql.ts';
import type { V1ImageRow } from './test-utils/build-v1-image-sql.ts';
import { v1Images } from './v1-images.ts';

interface V1TestImage {
  // its call is the record before it
  readonly row: V1ImageRow;
  readonly content: Uint8Array;
  readonly prompt?: string;
  readonly references?: readonly string[];

  // the code file that an import copied
  readonly file?: string;

  // what became of its tool result in v1
  readonly fate?: 'forgotten' | 'lost';
}

interface V1Named {
  readonly sequence: number;
  readonly imageID: string;
  readonly name: string | null;
  readonly fate?: 'forgotten';
}

// A call of a tool that gives images back, with its result in the record after it.
interface V1Asked {
  readonly sequence: number;
  readonly tool: string;
  readonly input: Record<string, string>;
  readonly result: Record<string, string | Record<string, string>[]>;
}

interface V1Contents {
  readonly images: readonly V1TestImage[];
  readonly names?: readonly V1Named[];
  readonly asked?: readonly V1Asked[];

  // the v1 IDs of the code files that the import of code runs brought
  readonly codeFiles?: readonly string[];

  // rows beyond the images above, such as a damaged one
  readonly extraSQL?: readonly string[];
}

// A v1 source that holds the images, a staged store whose history holds each record as the general
// import writes it, then a kernel host with the images on the same store, as nixie starts once the
// import activates.
async function setupTest(contents: V1Contents) {
  const names = contents.names ?? [];
  const asked = contents.asked ?? [];

  const v1 = createV1TestSource({
    records: [
      ...asked.flatMap((call) => [
        buildV1Record({
          sequence: call.sequence,
          kind: 'tool_called',
          payload: JSON.stringify({ tool: call.tool }),
        }),
        buildV1Record({ sequence: call.sequence + 1, kind: 'tool_result', parent: call.sequence }),
      ]),
      ...contents.images.flatMap((image) => [
        buildV1Record({ sequence: image.row.sequence - 1, kind: 'tool_called' }),
        buildV1Record({
          sequence: image.row.sequence,
          kind: 'tool_result',
          parent: image.row.sequence - 1,
        }),
      ]),
      ...names.map((named) =>
        buildV1Record({
          sequence: named.sequence,
          kind: 'image.named',
          payload: JSON.stringify({ image: named.imageID }),
        }),
      ),
    ].toSorted((left, right) => left.sequence - right.sequence),
    extraSQL: [
      ...buildV1ImageSQL(contents.images.map((image) => image.row)),
      ...(contents.extraSQL ?? []),
    ],
  });

  onTestFinished(() => {
    v1.close();
  });

  const keyRing = openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 7));
  const ids = createTestIDs();
  const log = openEventLog({ keyRing, ids, projections: [], inMemory: [] });
  const owner = { role: 'owner', id: crypto.randomUUID(), label: 'Owner' };
  const assistant = { role: 'assistant', id: crypto.randomUUID(), label: 'Assistant' };
  const clock = manualClock(1_000_000);
  const opening = { keyRing, clock, ids, roles: { owner: 'Owner', assistant: 'Assistant' } };

  // the short IDs of the host that starts later
  const hosted = Promise.withResolvers<ShortIDs>();

  const images = createImages({
    providers: [],
    defaults: {
      defaultProfile: 'studio',
      profiles: {
        studio: {
          provider: 'studio',
          model: 'studio-1',
          dollars: { '1024x1024': 0.04, '1536x1024': 0.04, '1024x1536': 0.04 },
        },
      },
    },
    isOwner: (actor) => actor.id === owner.id,
    paid: {
      charge: () => Promise.resolve(),
      settle: () => Promise.resolve(),
    },
    readShortID: async (wired, subject) => {
      const shortIDs = await hosted.promise;

      return shortIDs.readShortID(subject, wired);
    },
    resolveShortID: async (wired, shortID) => {
      const shortIDs = await hosted.promise;

      return shortIDs.resolve(shortID, wired);
    },
    clock,
  });

  const features = [images.feature];
  const secretsService = secrets.create({ alsoKnown: new Set() });
  const desk = buildSubjectsService('desk', ['thread']);

  const store = await createTestStore(
    listOwnerSchemas([
      ...features,
      ...[secretsService, desk].flatMap((service) => service.owner ?? []),
    ]),
  );

  const outside = createOutsideStorage();

  const services = [
    secretsService,
    desk,
    files.create({
      storage: outside.storage,
      userID: owner.id,
      threadType: 'desk.thread',
      scrubBytes: (bytes) => bytes,
      uploads: [],
    }),
  ];

  const kept = { ...store, close: () => Promise.resolve() };

  const staged = await stageImport(kept, {
    ...opening,
    features,
    services,
    importedActors: [owner, assistant],
  });

  invariant(staged.kind === 'staged', () => `the store stages: ${JSON.stringify(staged)}`);

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const eventIDs = new Map<number, string>();

  const eventIDOf = (sequence: number) => {
    const eventID = eventIDs.get(sequence) ?? crypto.randomUUID();

    eventIDs.set(sequence, eventID);

    return eventID;
  };

  const buildHistory = (
    sequence: number,
    kind: string,
    content: ImportRecord['content'],
  ): ImportRecord => ({
    eventID: eventIDOf(sequence),
    seq: sequence,
    atMs: sequence * 1000,
    actorID: assistant.id,
    kind: `history.${kind}`,
    subject: { type: 'history.thread', id: 'conversation' },
    content,
  });

  const buildResult = (image: V1TestImage): ImportRecord['content'] => {
    if (image.fate !== undefined) {
      return { kind: 'erased', erasedAtMs: image.fate === 'forgotten' ? 1 : null };
    }

    const prompt = image.prompt;
    const references = image.references;

    const result = {
      image: image.row.imageID,
      ...(prompt === undefined ? {} : { prompt }),
      ...(references === undefined ? {} : { references: [...references] }),
    };

    return {
      kind: 'present',
      payload: { fields: { result }, payload: {} },
      attachments: [{ attachmentID: `${eventIDOf(image.row.sequence)}:0`, bytes: image.content }],
    };
  };

  const history = [
    ...contents.images.flatMap((image) => {
      const input = image.file === undefined ? {} : { file: image.file };

      return [
        buildHistory(image.row.sequence - 1, 'tool_called', {
          kind: 'present',
          payload: { fields: { input }, payload: {} },
        }),
        buildHistory(image.row.sequence, 'tool_result', buildResult(image)),
      ];
    }),
    ...asked.flatMap((call) => [
      buildHistory(call.sequence, 'tool_called', {
        kind: 'present',
        payload: { fields: { input: call.input }, payload: { tool: call.tool } },
      }),
      buildHistory(call.sequence + 1, 'tool_result', {
        kind: 'present',
        payload: { fields: { result: call.result }, payload: {} },
      }),
    ]),
    ...names.map((named) => {
      const content: ImportRecord['content'] =
        named.fate === 'forgotten'
          ? { kind: 'erased', erasedAtMs: 1 }
          : {
              kind: 'present',
              payload: { fields: { name: named.name }, payload: { image: named.imageID } },
            };

      return buildHistory(named.sequence, 'image.named', content);
    }),
  ].toSorted((left, right) => (left.seq ?? 0) - (right.seq ?? 0));

  const codeFiles = (contents.codeFiles ?? []).map((shortID) => ({
    shortID,
    fileID: crypto.randomUUID(),
  }));

  await store.withWriteTransaction(async (tx) => {
    await importEvents(tx, log, history);

    for (const codeFile of codeFiles) {
      const built = buildFileImport(
        {
          ...codeFile,
          name: 'chart.png',
          mediaType: 'image/png',
          content: new Uint8Array([1]),
          feature: 'code',
          threadIDs: [],
          atMs: 1000,
          actorID: assistant.id,
          references: [],
        },
        () => crypto.randomUUID(),
      );

      await importEvents(tx, log, built.records);

      await outside.storage.write(codeFile.fileID, built.sealed);
    }
  });

  const target: StagedStore = {
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    eventIDOf,
    fingerprint: () => '',
    files: outside.storage,
    actors: { ownerID: owner.id, assistantID: assistant.id, systemID: 'system/history' },
  };

  const importer = v1Images();

  return {
    check: () => importer.check(v1.source),
    runImport: () => importer.run(v1.source, target),
    verify: () => importer.verify(v1.source, target),
    assistantID: assistant.id,
    eventIDOf,
    writeImages: (pictures: readonly ImageImport[]) =>
      store.withWriteTransaction(async (tx) => {
        const events = buildImageImportEvents(pictures, () => crypto.randomUUID());

        await importEvents(tx, log, events.records);

        for (const picture of events.contents) {
          await outside.storage.write(picture.fileID, picture.sealed);
        }
      }),
    readHistory: (sequence: number) =>
      store.withReadTransaction((tx) => log.readPayload(tx, eventIDOf(sequence))),
    startNixie: async () => {
      const activated = await activateImport(
        {
          store: kept,
          clock,
          actors: [
            { role: 'owner', label: 'Owner' },
            { role: 'assistant', label: 'Assistant' },
          ],
        },
        { sourceFingerprint: 'synthetic', manifest: {} },
      );

      invariant(activated.kind === 'activated', () => `activates: ${JSON.stringify(activated)}`);

      const installation = await openInstallation(kept, {
        ...opening,
        rootKeyTexts: [],
        beforeUpgrade: null,
        endUpgrade: null,
      });

      invariant(installation.kind === 'opened', () => `opens: ${JSON.stringify(installation)}`);

      const started = await startHost(installation, {
        features,
        services,
        capabilities: buildTestCapabilities(features, services),
        policy: allowAll,
        policyTimeoutMs: 5000,
        yourActorID: owner.id,
        whenUnknown: { read: 'fail', change: 'ask' },
        scrubText: (text) => text,
        scrubPayload: (event: Parameters<ScrubPayload>[0]) => event.payload,
        outbox: () => Promise.resolve({ kind: 'delivered' }),
        log: () => {},
      });

      invariant(started.kind === 'started', `nixie did not start: ${JSON.stringify(started)}`);
      onTestFinished(() => started.host.stop({ graceMs: 0 }));

      hosted.resolve(started.host.shortIDs);

      const user = started.host.capability(owner, [
        'images.list',
        'images.read',
        'images.forget',
        'files.open',
        'kernel.forget',
      ]);

      return {
        list: () => user.actByName('images.list', { isForgotten: false, limit: 30 }),
        read: (imageID: string) => user.actByName('images.read', { imageID }),
        readFileID: async (imageID: string) => {
          const read = await user.actByName('images.read', { imageID });

          invariant(read.kind === 'done', `images.read ended ${read.kind}`);

          const picture = z.object({ fileID: z.string() });

          return z.object({ picture }).parse(read.value).picture.fileID;
        },
        forget: (imageID: string) => user.actByName('images.forget', { imageID }),

        // As the assistant opens a file in a thread that v1 never had.
        openInNewThread: (file: string) =>
          started.host
            .capability(assistant, ['files.open'], {
              cause: [{ type: 'desk.thread', id: 'a-later-thread' }],
            })
            .actByName('files.open', { file }),
        forgetCodeFile: (shortID: string) => {
          const codeFile = codeFiles.find((each) => each.shortID === shortID);

          invariant(codeFile !== undefined, `the test brought no code file ${shortID}`);

          return user.act('kernel.forget', {
            subject: { type: 'files.file', id: codeFile.fileID },
          });
        },
      };
    },
  };
}

test('it reports each image that it brought, and verify finds nothing amiss', async () => {
  const content = await encodeTestPicture({ width: 8, height: 6 }, 'png');

  const ctx = await setupTest({
    images: [
      {
        row: {
          imageID: 'heron00001',
          uuid: 'uuid-heron',
          sequence: 2,
          source: 'draw',
          size: '8x6',
        },
        content,
        prompt: 'a heron',
        references: [],
      },
      {
        row: {
          imageID: 'storm00001',
          uuid: 'uuid-storm',
          sequence: 4,
          source: 'draw',
          size: '8x6',
        },
        content,
        fate: 'forgotten',
      },
      {
        row: { imageID: 'gate000001', uuid: 'uuid-gate', sequence: 6, source: 'draw', size: '8x6' },
        content,
        fate: 'lost',
      },
    ],
  });

  const report = await ctx.runImport();
  const mismatches = await ctx.verify();

  expect({ report, mismatches }).toStrictEqual({
    report: {
      counts: {
        images: 1,
        bytesCopied: content.byteLength,
        imagesForgotten: 1,
        imagesLost: 1,
        alreadyImported: 0,
      },
      accounted: {
        images: { kind: 'rows', imported: 1, skipped: 1, pending: 0, unrepresentable: 1 },
      },
      excluded: [
        { table: 'images', rows: 1, reason: 'v1 had forgotten the image' },
        {
          table: 'images',
          rows: 1,
          reason:
            "the key of the tool result that held the image is gone, so the image can't be read",
        },
      ],
    },
    mismatches: [],
  });
});

test('it brings an edit under its v1 ID, with its prompt, its newest name, its pin and the image it started from', async () => {
  const content = await encodeTestPicture({ width: 8, height: 6 }, 'png');

  const ctx = await setupTest({
    images: [
      {
        row: {
          imageID: 'heron00001',
          uuid: 'uuid-heron',
          sequence: 2,
          source: 'draw',
          size: '8x6',
        },
        content,
        prompt: 'a heron',
        references: [],
      },
      {
        row: {
          imageID: 'storm00001',
          uuid: 'uuid-storm',
          sequence: 4,
          parentID: 'heron00001',
          source: 'draw',
          isPinned: true,
          size: '8x6',
        },
        content,
        prompt: 'make the sky stormy',
        references: [],
      },
    ],
    names: [
      { sequence: 5, imageID: 'storm00001', name: 'Rain' },
      { sequence: 6, imageID: 'storm00001', name: 'Storm' },
    ],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const read = await nixie.read('storm00001');

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      imageID: 'uuid-storm',
      shortID: 'storm00001',
      fromImageID: 'uuid-heron',
      origin: 'drawn',
      size: '8x6',
      name: 'Storm',
      prompt: 'make the sky stormy',
      isPinned: true,
      madeAtMs: 4000,
    },
  });
});

test('it brings an edit of a forgotten image without the link to it', async () => {
  const content = await encodeTestPicture({ width: 8, height: 6 }, 'png');

  const ctx = await setupTest({
    images: [
      {
        row: {
          imageID: 'heron00001',
          uuid: 'uuid-heron',
          sequence: 2,
          source: 'draw',
          size: '8x6',
        },
        content,
        fate: 'forgotten',
      },
      {
        row: {
          imageID: 'storm00001',
          uuid: 'uuid-storm',
          sequence: 4,
          parentID: 'heron00001',
          source: 'draw',
          size: '8x6',
        },
        content,
        prompt: 'make the sky stormy',
        references: [],
      },
    ],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const listed = await nixie.list();

  expect(listed).toMatchObject({
    kind: 'done',
    value: { images: [{ imageID: 'uuid-storm', fromImageID: null }] },
  });
});

test('it leaves out a name that v1 forgot or took away', async () => {
  const content = await encodeTestPicture({ width: 8, height: 6 }, 'png');

  const ctx = await setupTest({
    images: [
      {
        row: {
          imageID: 'heron00001',
          uuid: 'uuid-heron',
          sequence: 2,
          source: 'draw',
          size: '8x6',
        },
        content,
        references: [],
      },
      {
        row: { imageID: 'gate000001', uuid: 'uuid-gate', sequence: 4, source: 'draw', size: '8x6' },
        content,
        references: [],
      },
    ],
    names: [
      { sequence: 5, imageID: 'heron00001', name: 'Heron' },
      { sequence: 6, imageID: 'heron00001', name: null },
      { sequence: 7, imageID: 'gate000001', name: 'Gate', fate: 'forgotten' },
    ],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const listed = await nixie.list();

  expect(listed).toMatchObject({
    kind: 'done',
    value: {
      images: [
        { imageID: 'uuid-gate', name: null },
        { imageID: 'uuid-heron', name: null },
      ],
    },
  });
});

test('it erases the v1 records of an image that you forget', async () => {
  const content = await encodeTestPicture({ width: 8, height: 6 }, 'png');

  const ctx = await setupTest({
    images: [
      {
        row: {
          imageID: 'heron00001',
          uuid: 'uuid-heron',
          sequence: 2,
          source: 'draw',
          size: '8x6',
        },
        content,
        prompt: 'a heron',
        references: [],
      },
    ],
    names: [{ sequence: 3, imageID: 'heron00001', name: 'Heron' }],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const forgotten = await nixie.forget('uuid-heron');
  const left = await Promise.all([1, 2, 3].map((sequence) => ctx.readHistory(sequence)));

  expect(forgotten.kind).toBe('done');
  expect(left.map((payload) => payload.kind)).toStrictEqual(['erased', 'erased', 'erased']);
});

test('it erases each v1 call and result that repeats the name or prompt of an image you forget, and no other', async () => {
  const content = await encodeTestPicture({ width: 8, height: 6 }, 'png');

  const ctx = await setupTest({
    images: [
      {
        row: {
          imageID: 'heron00001',
          uuid: 'uuid-heron',
          sequence: 2,
          source: 'draw',
          size: '8x6',
        },
        content,
        prompt: 'a heron',
      },
    ],
    asked: [
      {
        sequence: 3,
        tool: 'image.name',
        input: { image: 'heron00001', name: 'Heron' },
        result: { image: 'heron00001', name: 'Heron' },
      },
      {
        sequence: 5,
        tool: 'image.name',
        input: { image: 'uuid-heron', name: 'Grey heron' },
        result: { error: 'refused' },
      },
      {
        sequence: 7,
        tool: 'image.list',
        input: {},
        result: { images: [{ image: 'gate000001' }, { image: 'heron00001', prompt: 'a heron' }] },
      },
      {
        sequence: 9,
        tool: 'image.read',
        input: { image: 'heron00001' },
        result: { image: 'heron00001', prompt: 'a heron' },
      },
      {
        sequence: 11,
        tool: 'image.name',
        input: { image: 'gate000001', name: 'Gate' },
        result: { image: 'gate000001', name: 'Gate' },
      },
    ],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();

  await nixie.forget('uuid-heron');

  const left = await Promise.all(
    [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(async (sequence) => {
      const read = await ctx.readHistory(sequence);

      return [sequence, read.kind];
    }),
  );

  expect(left).toStrictEqual([
    [3, 'erased'],
    [4, 'erased'],
    [5, 'erased'],
    [6, 'erased'],
    [7, 'present'],
    [8, 'erased'],
    [9, 'present'],
    [10, 'erased'],
    [11, 'present'],
    [12, 'present'],
  ]);
});

test('it brings the picture of a code run, which goes when you forget its file', async () => {
  const content = await encodeTestPicture({ width: 8, height: 6 }, 'png');

  const ctx = await setupTest({
    images: [
      {
        row: {
          imageID: 'chart00001',
          uuid: 'uuid-chart',
          sequence: 2,
          source: 'file',
          sourceSequence: 1,
          size: '8x6',
        },
        content,
        file: 'beds000001',
      },
    ],
    codeFiles: ['beds000001'],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const before = await nixie.read('uuid-chart');

  await nixie.forgetCodeFile('beds000001');

  const after = await nixie.read('uuid-chart');

  expect({ before, after }).toMatchObject({
    before: { kind: 'done', value: { origin: 'file' } },
    after: { kind: 'refused', refusal: { kind: 'forgotten' } },
  });
});

test('it brings nothing twice', async () => {
  const content = await encodeTestPicture({ width: 8, height: 6 }, 'png');

  const ctx = await setupTest({
    images: [
      {
        row: {
          imageID: 'heron00001',
          uuid: 'uuid-heron',
          sequence: 2,
          source: 'draw',
          size: '8x6',
        },
        content,
        references: [],
      },
    ],
  });

  await ctx.runImport();

  const again = await ctx.runImport();

  expect(again.counts).toMatchObject({ images: 0, alreadyImported: 1 });
});

test('it names an image that the import never brought, when it verifies', async () => {
  const content = await encodeTestPicture({ width: 8, height: 6 }, 'png');

  const ctx = await setupTest({
    images: [
      {
        row: {
          imageID: 'heron00001',
          uuid: 'uuid-heron',
          sequence: 2,
          source: 'draw',
          size: '8x6',
        },
        content,
        references: [],
      },
    ],
  });

  const mismatches = await ctx.verify();

  expect(mismatches).toStrictEqual([{ what: 'image heron00001', detail: 'it was not imported' }]);
});

test('it refuses an image whose record v1 no longer holds', async () => {
  const ctx = await setupTest({
    images: [],
    extraSQL: buildV1ImageSQL([
      { imageID: 'heron00001', uuid: 'uuid-heron', sequence: 90, source: 'draw', size: '8x6' },
    ]),
  });

  const refusals = await ctx.check();

  expect(refusals).toStrictEqual([
    {
      code: 'image-record-missing',
      detail:
        "the v1 image heron00001 points at record 90, which the v1 data doesn't hold; restore the v1 data from a backup taken by v1, and import again",
    },
  ]);
});

test('it refuses a source whose images break the form that v1 kept', async () => {
  const ctx = await setupTest({
    images: [],
    extraSQL: buildV1ImageSQL([
      { imageID: 'heron00001', uuid: 'uuid-heron', sequence: 90, source: 'draw', size: 'large' },
    ]),
  });

  const refusals = await ctx.check();

  expect(refusals.map((refusal) => refusal.code)).toStrictEqual(['source-damaged']);
});

test('it names an import whose photo mark differs from v1, when it verifies', async () => {
  const content = await encodeTestPicture({ width: 8, height: 6 }, 'png');

  const ctx = await setupTest({
    images: [
      {
        row: {
          imageID: 'fence00001',
          uuid: 'uuid-fence',
          sequence: 2,
          source: 'photo',
          sourceSequence: 1,
          size: '8x6',
        },
        content,
      },
    ],
  });

  await ctx.writeImages([
    {
      imageID: 'uuid-fence',
      shortID: 'fence00001',
      fileID: 'file-fence',
      fileShortID: 'fle_fence',
      content,
      size: '8x6',
      atMs: 2000,
      actorID: ctx.assistantID,
      origin: {
        kind: 'imported',
        hasPhoto: false,
        copies: [{ type: 'threads.message', id: ctx.eventIDOf(1) }],
      },
      sourceEventID: ctx.eventIDOf(2),
      quotingEventIDs: [],
      name: null,
      pinnedAtMs: null,
    },
  ]);

  const mismatches = await ctx.verify();

  expect(mismatches.map((mismatch) => mismatch.detail)).toStrictEqual(['its photo mark differs']);
});

test('it names each fact of a copy that differs from its v1 image, when it verifies', async () => {
  const content = await encodeTestPicture({ width: 8, height: 6 }, 'png');

  const ctx = await setupTest({
    images: [
      {
        row: {
          imageID: 'heron00001',
          uuid: 'uuid-heron',
          sequence: 2,
          source: 'draw',
          size: '8x6',
        },
        content,
        prompt: 'a heron',
        references: [],
      },
    ],
  });

  await ctx.writeImages([
    {
      imageID: 'uuid-heron',
      shortID: 'heron00001',
      fileID: 'file-heron',
      fileShortID: 'fle_heron',
      content: new Uint8Array([1]),
      size: '9x9',
      atMs: 1,
      actorID: ctx.assistantID,
      origin: {
        kind: 'drawn',
        prompt: 'a gate',
        fromImageID: null,
        referenceImageIDs: [],
        profile: 'studio',
        model: 'another',
      },
      sourceEventID: ctx.eventIDOf(2),
      quotingEventIDs: [],
      name: { text: 'Gate', atMs: 1, sourceEventID: ctx.eventIDOf(2) },
      pinnedAtMs: 1,
    },
  ]);

  const mismatches = await ctx.verify();

  expect(mismatches.map((mismatch) => mismatch.detail)).toStrictEqual([
    "its copy differs from the history's picture",
    'its prompt differs',
    'its name differs',
    'its pin differs',
    'its size differs',
    'its time differs',
    'what it was made from differs',
  ]);
});

test('it opens an imported picture to a thread that is made later', async () => {
  const content = await encodeTestPicture({ width: 8, height: 6 }, 'png');

  const ctx = await setupTest({
    images: [
      {
        row: {
          imageID: 'heron00001',
          uuid: 'uuid-heron',
          sequence: 2,
          source: 'draw',
          size: '8x6',
        },
        content,
        references: [],
      },
    ],
  });

  await ctx.runImport();

  const nixie = await ctx.startNixie();
  const fileID = await nixie.readFileID('uuid-heron');
  const opened = await nixie.openInNewThread(fileID);

  expect(opened).toMatchObject({ kind: 'done', value: { mediaType: 'image/png' } });
});
