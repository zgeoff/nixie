import { expect, test } from 'bun:test';
import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { defineFeature } from '@heynixie/kernel';
import { forgetAndReadTraces, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';
import { createRequestCopies } from './create-request-copies.ts';

async function setupTest(
  options: {
    bytes?: number;
    known?: readonly string[];
    startsOn?: boolean;
    ownerActorID?: string;
  } = {},
) {
  const outside = createOutsideStorage();
  const savedFiles = createOutsideStorage();

  const createParts = () => {
    const secretsService = secrets.create({
      browsers: buildTestBrowsers(),
      alsoKnown: new Set(options.known),
    });

    const filing = files.create({
      storage: savedFiles.storage,
      threadType: 'garden.note',
      uploads: [],
      scrubBytes: (bytes) => bytes,
    });

    const models = createModels({
      providers: [buildTestProvider({ id: 'orchard' })],
      copies: createRequestCopies({
        storage: outside.storage,
        startsOn: options.startsOn ?? false,
        days: 7,
        bytes: options.bytes ?? 1_000_000,
        scrubText: secretsService.scrubText,
        ...(options.ownerActorID === undefined ? {} : { ownerActorID: options.ownerActorID }),
      }),
    });

    const kit = defineFeature()({
      name: 'garden',
      subjects: { note: { shortIDPrefix: 'nte', forget: 'plain' } },
      migrations: [],
    });

    const garden = kit.feature({
      operations: {},
      projections: [
        kit.projection({
          name: 'notes',
          version: 1,
          kinds: ['garden.noted'],
          reset: () => Promise.resolve(),
          apply: () => Promise.resolve(),
          forget: () => Promise.resolve(),
        }),
      ],
    });

    const feature = models.withInspection({
      ...EMPTY_MODEL_INSPECTION,
      requests: {
        ...EMPTY_MODEL_INSPECTION.requests,
        readReport: (_wired, requestID) =>
          Promise.resolve({
            origin: { inboxID: 'bed', turnID: 'turn-1', requestID },
            startedSeq: 1,
            requests: [],
          }),
      },
      readTurnAgent: () => Promise.resolve({ name: 'Garden assistant' }),
      mayReadRequest: () => Promise.resolve(true),
    });

    return { services: [secretsService, filing] as const, filing, models, garden, feature };
  };

  let parts = createParts();

  let testHost = await startTestHost({
    features: [parts.feature, parts.garden],
    services: parts.services,
    startMs: 1_000_000,
    workers: 'running',
  });

  const act = (operation: string, input: object) =>
    testHost.capability().actByName(operation, input);

  const readCopy = (requestID: string) =>
    parts.models.copies?.readCopyBody(requestID, { read: testHost.host.readPorts });

  return {
    testHost,
    outside,
    savedFiles,
    act,
    readOpenedFile: (fileID: string) => parts.filing.web.readOpened(fileID),
    clock: testHost.clock,
    keep: (forHours: number | 'always' | null) => act('models.keep-copies', { forHours }),
    drop: () => act('models.keep-copies', { forHours: null, drop: true }),
    list: async (until: { untilMs?: number } = {}) => {
      const read = await act('models.read-copies', { threadID: 'bed', ...until });

      invariant(read.kind === 'done', 'the copies were refused');

      return read.value;
    },

    // Writes a note that a request may quote.
    write: (id: string) =>
      testHost.write(parts.garden, async (tx) => {
        await tx.append({
          kind: 'garden.noted',
          subject: { type: 'garden.note', id },

          payload: { text: 'The gate code is 4417.' },
        });
      }),
    forget: (id: string) =>
      testHost.write(parts.garden, async (tx) => {
        await tx.forget({ type: 'garden.note', id });
      }),

    // Sends a request of the bed that quotes the note.
    send: (requestID: string, body: string) => {
      invariant(parts.models.copies !== null);

      return parts.models.copies.keepCopy(
        {
          feature: 'garden',
          threadID: 'bed',
          requestID,
          url: 'https://orchard.test/v1',
          body: new TextEncoder().encode(body),
        },
        { read: testHost.host.readPorts, write: testHost.host.writePorts },
      );
    },
    readBody: async (requestID: string) => {
      const read = await readCopy(requestID);

      return read?.kind === 'read' ? new TextDecoder().decode(read.bytes) : (read?.kind ?? null);
    },

    // The body of each copy in the storage, under its request's ID. Throws on one that doesn't open.
    readBodies: async () => {
      const bodies = new Map<string, string>();

      for (const requestID of outside.held.keys()) {
        const read = await readCopy(requestID);

        invariant(read?.kind === 'read', `the copy of ${requestID} stayed and does not open`);

        bodies.set(requestID, new TextDecoder().decode(read.bytes));
      }

      return bodies;
    },
    restore: () => testHost.writeRestored({ copyID: 'backup-1', takenAtMs: 1_000_000 }),
    restart: async (rebuildCopies = false) => {
      parts = createParts();

      const models = parts.feature;

      const feature = rebuildCopies
        ? {
            ...models,
            projections: models.projections.map((projection) =>
              projection.name === 'copies'
                ? { ...projection, version: projection.version + 1 }
                : projection,
            ),
          }
        : models;

      testHost = await testHost.restart([feature, parts.garden], parts.services);

      await waitForQuiet();
    },
    crash: async () => {
      parts = createParts();

      testHost = await testHost.crash([parts.feature, parts.garden], parts.services);

      await waitForQuiet();
    },
  };
}

test('it keeps the copy that quotes a message once the message is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.write('path');
  await ctx.keep('always');
  await ctx.send('first', 'The gate code is 4417.');
  await ctx.send('second', 'The path is wet.');
  await ctx.forget('gate');

  await waitForQuiet();

  expect({ held: [...ctx.outside.held.keys()], body: await ctx.readBody('first') }).toStrictEqual({
    held: ['first', 'second'],
    body: 'The gate code is 4417.',
  });
});

test('it erases the original and keeps the saved request', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.keep('always');
  await ctx.send('first', 'You said: The gate code is 4417.');

  const traces = await forgetAndReadTraces(ctx.testHost, {
    words: 'gate code is 4417',
    forget: () => ctx.forget('gate'),
    readFiles: ctx.readBodies,
  });

  expect(traces).toStrictEqual({
    before: ['log: garden.noted', 'file: first'],
    after: ['file: first'],
  });
});

test('it keeps the request when a message is forgotten as the copy that quotes it is written', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.keep('always');

  ctx.outside.at = async (moment) => {
    if (moment === 'stored') {
      await ctx.forget('gate');
    }
  };

  await ctx.send('first', 'The gate code is 4417.');

  await waitForQuiet();

  expect({ held: ctx.outside.held.size, list: await ctx.list() }).toStrictEqual({
    held: 1,
    list: [expect.objectContaining({ requestID: 'first' })],
  });
});

test('it leaves no file after a start that follows a crash in the write of a copy', async () => {
  const ctx = await setupTest();

  const stored = Promise.withResolvers<void>();

  await ctx.write('gate');
  await ctx.keep('always');

  ctx.outside.at = (moment) => {
    if (moment !== 'stored') {
      return Promise.resolve();
    }

    stored.resolve();

    return new Promise(() => {});
  };

  void ctx.send('first', 'The gate code is 4417.');

  await stored.promise;

  const before = ctx.outside.held.size;

  ctx.outside.at = () => Promise.resolve();

  await ctx.crash();

  expect({ before, after: ctx.outside.held.size }).toStrictEqual({ before: 1, after: 0 });
});

test('it throws when the storage takes no copy, and removes what is left of it', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.keep('always');

  ctx.outside.at = (moment) =>
    moment === 'put' ? Promise.reject(new Error('no space left')) : Promise.resolve();

  await expect(ctx.send('first', 'The gate code is 4417.')).rejects.toThrow('no space left');

  ctx.clock.advance(10 * 60_000);

  await waitForQuiet();

  const answered = await ctx.list();

  expect(answered).toStrictEqual([]);
});

test('it keeps no copy until the user turns copies on, and none after they turn them off', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.send('first', 'one');
  await ctx.keep('always');
  await ctx.send('second', 'two');
  await ctx.keep(null);
  await ctx.send('third', 'three');

  const answered = await ctx.list();

  expect(answered).toStrictEqual([{ requestID: 'second', atMs: 1_000_000, bytes: 3 }]);
});

test('it keeps copies until the end of an hour, across a restart and a pause', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');

  const kept = await ctx.keep(1);

  await ctx.act('kernel.pause', {});
  await ctx.restart();

  ctx.clock.advance(60 * 60_000 - 1);

  await ctx.send('first', 'one');

  ctx.clock.advance(1);

  await ctx.send('second', 'two');

  expect({ kept, held: [...ctx.outside.held.keys()] }).toStrictEqual({
    kept: expect.toContainEntry(['value', { isOn: true, untilMs: 1_000_000 + 60 * 60_000 }]),
    held: ['first'],
  });
});

test('it cuts a time to 24 hours', async () => {
  const ctx = await setupTest();
  const answered = await ctx.keep(100);

  expect(answered).toMatchObject({
    value: { isOn: true, untilMs: 1_000_000 + 24 * 60 * 60_000 },
  });
});

test('it deletes every copy as it stops', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.keep('always');
  await ctx.send('first', 'one');
  await ctx.send('second', 'two');

  const dropped = await ctx.drop();

  await waitForQuiet();

  const list = await ctx.list();

  expect({ dropped, list, held: [...ctx.outside.held.keys()] }).toStrictEqual({
    dropped: expect.toContainEntry(['value', { isOn: false, untilMs: null }]),
    list: [],
    held: [],
  });
});

test('it keeps new copies once you turn them on again after you deleted the old ones', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.keep('always');
  await ctx.send('first', 'one');
  await ctx.drop();
  await ctx.keep('always');
  await ctx.send('second', 'two');

  await waitForQuiet();

  expect([...ctx.outside.held.keys()]).toStrictEqual(['second']);
});

test('it deletes the copies that an earlier stop left', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.keep('always');
  await ctx.send('first', 'one');
  await ctx.keep(null);

  const before = [...ctx.outside.held.keys()];

  await ctx.drop();

  await waitForQuiet();

  expect({ before, after: [...ctx.outside.held.keys()] }).toStrictEqual({
    before: ['first'],
    after: [],
  });
});

test('it removes deleted request bytes even if the projection rebuilds before upkeep can remove them', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.keep('always');
  await ctx.send('first', 'one');

  ctx.outside.at = (moment) =>
    moment === 'remove' ? Promise.reject(new Error('the folder is gone')) : Promise.resolve();

  await ctx.drop();

  await waitForQuiet();

  const failed = { held: ctx.outside.held.size, body: await ctx.readBody('first') };

  await ctx.restart(true);

  ctx.outside.at = () => Promise.resolve();

  ctx.clock.advance(10 * 60_000);

  await waitForQuiet();

  expect({ failed, later: ctx.outside.held.size }).toStrictEqual({
    failed: { held: 1, body: 'missing' },
    later: 0,
  });
});

test('it leaves no file when you delete the copies as one is written', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.keep('always');

  ctx.outside.at = async (moment) => {
    if (moment === 'put') {
      await ctx.drop();

      await waitForQuiet();
    }
  };

  await ctx.send('first', 'one');

  await waitForQuiet();

  const list = await ctx.list();

  expect({ list, held: ctx.outside.held.size }).toStrictEqual({ list: [], held: 0 });
});

test('it removes the file of a copy you deleted as it was written, after a crash', async () => {
  const ctx = await setupTest();

  const stored = Promise.withResolvers<void>();

  await ctx.write('gate');
  await ctx.keep('always');

  ctx.outside.at = (moment) => {
    if (moment !== 'stored') {
      return Promise.resolve();
    }

    stored.resolve();

    return new Promise(() => {});
  };

  void ctx.send('first', 'one');

  await stored.promise;

  await ctx.drop();

  await waitForQuiet();

  const before = ctx.outside.held.size;

  ctx.outside.at = () => Promise.resolve();

  await ctx.crash();

  expect({ before, after: ctx.outside.held.size }).toStrictEqual({ before: 1, after: 0 });
});

test.each([
  { forHours: 24, drop: true },
  { forHours: 'always', drop: true },
  { forHours: 24, drop: false },
] as const)('it refuses drop: $drop as it turns copies on with $forHours', async (input) => {
  const ctx = await setupTest();
  const refused = await ctx.act('models.keep-copies', input);

  expect(refused).toMatchObject({ kind: 'invalid', issues: [{ path: ['drop'] }] });
});

test('it holds off across a restart until the user turns copies on', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.keep('always');
  await ctx.keep(null);
  await ctx.restart();
  await ctx.send('first', 'one');
  await ctx.keep('always');
  await ctx.send('second', 'two');

  expect([...ctx.outside.held.keys()]).toStrictEqual(['second']);
});

test('it removes the oldest copies past the bytes, and each past the days', async () => {
  const ctx = await setupTest({ bytes: 8 });

  await ctx.write('gate');
  await ctx.keep('always');
  await ctx.send('first', 'aaaa');

  ctx.clock.advance(1000);

  await ctx.send('second', 'bbbb');

  ctx.clock.advance(1000);

  await ctx.send('third', 'cccc');

  await waitForQuiet();

  const pastBytes = [...ctx.outside.held.keys()];

  const opened = await ctx.act('models.read-copy', { requestID: 'second' });

  invariant(opened.kind === 'done', 'the second copy opens before it expires');

  const saved = z.object({ fileID: z.string() }).parse(opened.value);

  ctx.clock.advance(7 * 24 * 60 * 60_000);

  await waitForQuiet();

  const after = await ctx.readOpenedFile(saved.fileID);

  expect({ pastBytes, pastDays: ctx.outside.held.size, after }).toStrictEqual({
    pastBytes: ['second', 'third'],
    pastDays: 0,
    after: { kind: 'missing' },
  });
});

test('it seals a copy, and cuts a secret nixie knows out of it as JSON writes it', async () => {
  const ctx = await setupTest({ known: ['marked"town-4417'] });

  await ctx.write('gate');
  await ctx.keep('always');
  await ctx.send('first', JSON.stringify({ text: 'It is marked"town-4417, by the gate.' }));

  const body = await ctx.readBody('first');

  const sealed = new TextDecoder().decode(ctx.outside.held.get('first'));

  expect({
    hasSecret: body?.includes('town-4417'),
    hasWords: body?.includes('by the gate'),
    isSealed: !sealed.includes('gate'),
  }).toStrictEqual({ hasSecret: false, hasWords: true, isSealed: true });
});

test('it cuts a secret out of JSON that a message quotes and out of a number, and leaves JSON', async () => {
  const ctx = await setupTest({ known: ['marked"town-4417', '87654321'] });

  const quoted = JSON.stringify({ code: 'marked"town-4417' });

  await ctx.write('gate');
  await ctx.keep('always');
  await ctx.send('first', JSON.stringify({ text: quoted, input: { code: 87_654_321 } }));

  const body = await ctx.readBody('first');

  const read: unknown = JSON.parse(body ?? '');

  expect({ read, hasSecret: /town-4417|87654321/u.test(body ?? '') }).toStrictEqual({
    read: { text: expect.toStartWith('{"code":'), input: { code: expect.toBeString() } },
    hasSecret: false,
  });
});

test('it lists the copies kept up to a time', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.keep('always');
  await ctx.send('first', 'one');

  ctx.clock.advance(1000);

  await ctx.send('second', 'two');

  const list = await ctx.list({ untilMs: 1_000_000 });

  expect(list).toStrictEqual([{ requestID: 'first', atMs: 1_000_000, bytes: 3 }]);
});

test('it opens a kept request as a JSON file and erases that file when you delete the copies', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.keep('always');
  await ctx.send('first', '{"query":"apple"}');

  const opened = await ctx.act('models.read-copy', { requestID: 'first' });

  invariant(opened.kind === 'done', JSON.stringify(opened));

  const saved = z.object({ fileID: z.string() }).parse(opened.value);

  const file = await ctx.readOpenedFile(saved.fileID);
  const dropped = await ctx.drop();
  const after = await ctx.readOpenedFile(saved.fileID);

  expect({ value: opened.value, file }).toStrictEqual({
    value: { bytes: 17, fileID: saved.fileID },
    file: {
      kind: 'read',
      file: expect.objectContaining({
        name: 'request-first.json',
        mediaType: 'application/json',
      }),
      bytes: new TextEncoder().encode('{"query":"apple"}'),
    },
  });

  expect(dropped).toMatchObject({ kind: 'done' });
  expect(after).toStrictEqual({ kind: 'missing' });
});

test('it opens the original bytes for a browser download without saving a duplicate', async () => {
  const ctx = await setupTest({ ownerActorID: 'owner' });

  await ctx.keep('always');
  await ctx.send('first', '{"query":"apple"}');

  const opened = await ctx.act('models.read-copy', { requestID: 'first' });
  const body = await ctx.readBody('first');

  expect(opened).toMatchObject({ kind: 'done', value: { bytes: 17 } });
  expect(opened).not.toHaveProperty('value.fileID');
  expect(body).toBe('{"query":"apple"}');
  expect(ctx.savedFiles.held.size).toBe(0);
});

test('it refuses to open an unknown request copy', async () => {
  const ctx = await setupTest();
  const refused = await ctx.act('models.read-copy', { requestID: 'other' });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'no-copy' } });
});

test('it removes the record of a copy that a restore brought back without its file, and no other file', async () => {
  const ctx = await setupTest();

  await ctx.write('gate');
  await ctx.keep('always');
  await ctx.send('first', 'one');
  await ctx.send('second', 'two');

  ctx.outside.held.delete('first');
  ctx.outside.held.set("the original's own", new Uint8Array());

  await ctx.restore();
  await ctx.restart();

  const list = await ctx.list();

  expect({ list, held: [...ctx.outside.held.keys()] }).toStrictEqual({
    list: [{ requestID: 'second', atMs: 1_000_000, bytes: 3 }],
    held: ['second', "the original's own"],
  });
});

test("it refuses a storage in nixie's own store", () => {
  const inStore = { ...createOutsideStorage().storage, isInStore: true };

  expect(() =>
    createRequestCopies({
      storage: inStore,
      startsOn: false,
      days: 7,
      bytes: 10,
      scrubText: (text) => text,
    }),
  ).toThrow();
});

test('it says on the page whether copies are kept, and until when', async () => {
  const ctx = await setupTest();

  const readShown = async () => {
    const read = await ctx.act('models.read', {});

    return /"copies":(?<shown>\{[^}]*\})/u.exec(JSON.stringify(read))?.groups?.['shown'];
  };

  const before = await readShown();

  await ctx.keep(24);

  const during = await readShown();

  ctx.clock.advance(24 * 3_600_000);

  const after = await readShown();

  await ctx.keep('always');

  expect([before, during, after, await readShown()]).toStrictEqual([
    '{"isOn":false,"untilMs":null}',
    '{"isOn":true,"untilMs":87400000}',
    '{"isOn":false,"untilMs":null}',
    '{"isOn":true,"untilMs":null}',
  ]);
});

test('it keeps copies from the first request when the deployment turned them on, until you stop them', async () => {
  const ctx = await setupTest({ startsOn: true });

  await ctx.write('gate');
  await ctx.send('first', 'one');
  await ctx.keep(null);
  await ctx.send('second', 'two');
  await ctx.restart();
  await ctx.send('third', 'three');

  const answered = await ctx.list();

  expect(answered).toStrictEqual([{ requestID: 'first', atMs: 1_000_000, bytes: 3 }]);
});
