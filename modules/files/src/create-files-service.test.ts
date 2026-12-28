import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import type { Actor } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { files } from './files.ts';
import { listKeptInFolder } from './state/list-kept-in-folder.ts';
import { buildNoisePNG } from './test-utils/build-noise-png.ts';
import { buildPNGHeader } from './test-utils/build-png-header.ts';
import { encodeTestPicture } from './test-utils/encode-test-picture.ts';
import { createOutsideStorage, createShed, startFilesHost } from './test-utils/index.ts';
import type { FileStorage } from './types.ts';

async function setupTest() {
  const assistant: Actor = { id: 'assistant', label: 'the assistant' };
  const outside = createOutsideStorage();

  const createParts = (storage: FileStorage | null = outside.storage) => {
    const shed = createShed();

    const services = [
      files.create({
        storage,
        userID: 'user',
        threadType: 'desk.thread',
        scrubBytes: (bytes) => bytes,
        uploads: [],
      }),
      buildSubjectsService('desk', ['thread']),
    ];

    return { shed, services };
  };

  const first = createParts();

  const testHost = await startTestHost({
    features: [first.shed.feature],
    services: first.services,
    actors: [assistant],
    workers: 'running',
  });

  const home = testHost.host.capability(assistant, ['shed.paint'], {
    cause: [{ type: 'desk.thread', id: 'home' }],
  });

  return {
    outside,

    // Paints on a nixie of its own that keeps no files.
    paintWithNoStorage: async () => {
      const parts = createParts(null);

      const bare = await startTestHost({
        features: [parts.shed.feature],
        services: parts.services,
        actors: [assistant],
        workers: 'running',
      });

      const painted = await bare.host
        .capability(assistant, ['shed.paint'], { cause: [{ type: 'desk.thread', id: 'home' }] })
        .actByName('shed.paint', { subject: 'beans' });

      return { painted, staged: await bare.readKindPayloads('files.staged') };
    },
    paint: async () => {
      const painted = await home.actByName('shed.paint', { subject: 'beans' });

      invariant(painted.kind === 'done', `painting ended ${JSON.stringify(painted)}`);
    },
    forgetPainted: async () => {
      const savedFiles = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('subject_id')
          .where('kind', '=', 'files.saved')
          .execute(),
      );

      for (const file of savedFiles) {
        await testHost
          .capability()
          .act('kernel.forget', { subject: { type: 'files.file', id: file.subject_id } });
      }
    },

    // Keeps each remove waiting until released.
    holdRemoves: () => {
      const reached = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();

      outside.at = (moment) => {
        if (moment !== 'remove') {
          return Promise.resolve();
        }

        reached.resolve();

        return gate.promise;
      };

      return { reached: reached.promise, release: gate.resolve };
    },
    stop: () => testHost.host.stop({ graceMs: 30_000 }),
    startAgain: async () => {
      const next = createParts();

      await testHost.restart([next.shed.feature], next.services);
    },
  };
}

test('it fails an action that makes a file, and notes nothing of it, with nowhere to keep bytes', async () => {
  const ctx = await setupTest();
  const tried = await ctx.paintWithNoStorage();

  expect(tried).toStrictEqual({
    painted: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'prepare failed: Invariant failed: this nixie keeps no files',
    },
    staged: [],
  });
});

test('it refuses to forget the storage record separately from the file', async () => {
  const host = await startFilesHost();
  const file = await host.writeFile('home', {});

  const subject = { type: 'files.bytes', id: file };

  const result = await host.act('kernel.forget', { subject });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    sentence: expect.any(String),
    refusal: { code: 'never-forgotten', subject, endedBy: 'files' },
  });
});

test('it keeps a saved file readable and in both backup lists after replaying an erased stage', async () => {
  const host = await startFilesHost();
  const file = await host.writeFile('home', {});

  await host.seedErasedStage(file);
  await host.restartStale();
  await host.host.runWorker('files.clean-up');

  expect({
    read: await host.service.readThreadFile.readBytes('home', file),
    kept: await host.readKeptIDs(host.host.clock.now() + 1),
    folder: await listKeptInFolder(host.host.store),
  }).toStrictEqual({
    read: {
      kind: 'read',
      file: { id: file, name: 'beds.csv', mediaType: 'text/csv', bytes: 7, durationMs: null },
      bytes: new TextEncoder().encode('beans,4'),
    },
    kept: [file],
    folder: [file],
  });
});

test('it removes forgotten bytes after a restart even when the stage was erased', async () => {
  const host = await startFilesHost();
  const file = await host.writeFile('home', {});

  await host.seedErasedStage(file);
  await host.forgetFile(file);
  await host.restartStale();
  await host.host.runWorker('files.clean-up');

  expect(host.outside.held.has(file)).toBe(false);

  const rows = await host.readRows();

  expect(rows).toStrictEqual({ files: [], opens: [] });
});

test('it removes the bytes of a forgotten file as soon as the forget commits', async () => {
  const ctx = await setupTest();

  await ctx.paint();
  await ctx.forgetPainted();

  await waitForQuiet();

  expect(ctx.outside.held.size).toBe(0);
});

test('it keeps the name of an upload in the record of the file alone, even after forgetting the message', async () => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const sent = await host.sendUpload('home', 'secret-garden.png', picture);

  await host.look('files.open', { file: sent.file });
  await host.look('files.list', { limit: 30 });

  const before = await host.readKindsHolding('secret-garden');

  await host.forgetMessage(sent.message);

  const after = await host.readKindsHolding('secret-garden');

  expect({ before, after }).toStrictEqual({ before: ['files.saved'], after: ['files.saved'] });
});

test('it keeps an upload under its bare name', async () => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const sent = await host.sendUpload('home', 'beds/north\n.png', picture);
  const opened = await host.act('files.open', { file: sent.file });

  expect(opened).toMatchObject({ kind: 'done', value: { name: 'north .png' } });
});

test('it keeps the upload once the message that brought it is forgotten', async () => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const sent = await host.sendUpload('home', 'fence.png', picture);

  await host.forgetMessage(sent.message);
  await host.host.runWorker('files.clean-up');

  const read = await host.service.readThreadFile.readPicture('home', sent.file, {
    longEdge: 1568,
    maxBytes: 5_000_000,
  });

  const listed = await host.act('files.list', { limit: 30 });

  expect({ read, listed, held: host.outside.held.size }).toMatchObject({
    read: { kind: 'picture' },
    listed: { kind: 'done', value: { files: [], next: null } },
    held: 1,
  });
});

test('it lists the origin of an upload even after its message is forgotten', async () => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const sent = await host.sendUpload('home', 'fence.png', picture);
  const before = await host.readList({ file: sent.file });

  await host.forgetMessage(sent.message);

  const after = await host.readList({ file: sent.file });

  const origin = { type: 'shed.sitting', id: sent.message };

  expect([before.files[0]?.['madeWith'], after.files[0]?.['madeWith']]).toStrictEqual([
    origin,
    origin,
  ]);
});

test('it cuts a secret from a file that a feature stages, and records the size that is left', async () => {
  const host = await startFilesHost({
    scrubBytes: (bytes) =>
      Buffer.from(
        Buffer.from(bytes).toString('latin1').replaceAll('fake-own-3', '[cut]'),
        'latin1',
      ),
  });

  const file = await host.writeFile('home', {
    bytes: Buffer.concat([Buffer.from('out: fake-own-3 '), Uint8Array.of(0xff, 0x00)]),
  });

  const read = await host.service.web.readOpened(file);

  expect(read).toMatchObject({
    kind: 'read',
    file: { bytes: 13 },
    bytes: Uint8Array.from([...Buffer.from('out: [cut] '), 0xff, 0x00]),
  });
});

test('it keeps a picture whole when its bytes hold a card code by chance', async () => {
  // every PNG holds IDAT, so it stands for digits that compressed bytes hold by chance
  const host = await startFilesHost({
    scrubBytes: (bytes) =>
      Buffer.from(Buffer.from(bytes).toString('latin1').replaceAll('IDAT', '[cut]'), 'latin1'),
  });

  const picture = await encodeTestPicture({ width: 40, height: 30 }, 'png');
  const file = await host.writeFile('home', { mediaType: 'image/png', bytes: picture });

  const read = await host.service.readThreadFile.readPicture('home', file, {
    longEdge: 1568,
    maxBytes: 5_000_000,
  });

  expect(read).toMatchObject({ kind: 'picture', width: 40, height: 30 });
});

test('it cuts a secret from a page that a feature stages as a picture', async () => {
  const host = await startFilesHost({
    scrubBytes: (bytes) =>
      Buffer.from(
        Buffer.from(bytes).toString('latin1').replaceAll('fake-own-3', '[cut]'),
        'latin1',
      ),
  });

  const file = await host.writeFile('home', {
    mediaType: 'image/png',
    bytes: Buffer.from('<p>fake-own-3</p>'),
  });

  const read = await host.service.web.readOpened(file);

  expect(read).toMatchObject({ kind: 'read', bytes: Uint8Array.from(Buffer.from('<p>[cut]</p>')) });
});

test('it refuses an upload of a type whose rule is off, and names the types it takes now', async () => {
  const listening = { isOn: false };

  const host = await startFilesHost({
    uploads: [
      { types: ['image/png'], maxBytes: 100 },
      {
        types: ['audio/mpeg'],
        maxBytes: 100,
        isOn: () => Promise.resolve(listening.isOn),
      },
    ],
  });

  const refused = await host.act('files.upload', { mediaType: 'audio/mpeg', bytes: 10 });

  listening.isOn = true;

  const taken = await host.act('files.upload', { mediaType: 'audio/mpeg', bytes: 10 });

  expect([refused, taken]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'wrong-type', types: ['image/png'] } },
    { kind: 'done' },
  ]);
});

test("it gives a file's facts inside a check to a thread that may open it, and says when its record is damaged", async () => {
  const host = await startFilesHost();
  const file = await host.writeFile('home', {});
  const mine = await host.readInfoInCheck('home', file);
  const theirs = await host.readInfoInCheck('task', file);

  await host.seedDamagedFile(file);

  const damaged = await host.readInfoInCheck('home', file);

  expect([mine, theirs, damaged]).toStrictEqual([
    { id: file, name: 'beds.csv', mediaType: 'text/csv', bytes: 7, durationMs: null },
    null,
    { kind: 'damaged' },
  ]);
});

test('#listKept gives each file saved before the moment and still kept', async () => {
  const host = await startFilesHost();
  const kept = await host.writeFile('home', {});
  const part = await host.writeFile(null, {}, { isListed: false });
  const forgotten = await host.writeFile('home', {});

  await host.forgetFile(forgotten);

  host.host.clock.advance(1000);

  const copiedAtMs = host.host.clock.now();

  await host.writeFile('home', {});

  const ids = await host.readKeptIDs(copiedAtMs);

  expect(ids).toStrictEqual([kept, part]);
});

test('#readPicture gives a cut-off JPEG that code wrote as a whole picture', async () => {
  const host = await startFilesHost();
  const jpeg = await encodeTestPicture({ width: 400, height: 300 }, 'jpeg');

  const file = await host.writeFile('home', {
    mediaType: 'image/jpeg',
    bytes: jpeg.subarray(0, jpeg.length / 2),
  });

  const read = await host.service.readThreadFile.readPicture('home', file, {
    longEdge: 1568,
    maxBytes: 5_000_000,
  });

  invariant(read.kind === 'picture', `the picture read as ${read.kind}`);

  const { bytes, ...facts } = read;

  expect(facts).toStrictEqual({
    kind: 'picture',
    mediaType: 'image/jpeg',
    width: 400,
    height: 300,
  });

  // a JPEG that holds its end marker is whole
  expect([...bytes.subarray(-2)]).toStrictEqual([0xff, 0xd9]);
});

test('#readPicture gives a PNG with no pixels as unreadable', async () => {
  const host = await startFilesHost();

  const file = await host.writeFile('home', {
    mediaType: 'image/png',
    bytes: buildPNGHeader({ width: 100, height: 100 }),
  });

  const read = await host.service.readThreadFile.readPicture('home', file, {
    longEdge: 1568,
    maxBytes: 5_000_000,
  });

  expect(read).toStrictEqual({ kind: 'unreadable', reason: 'ERR_IMAGE_DECODE_FAILED' });
});

test('#readPicture gives an upload that fits byte for byte, and scales it down for a smaller fit', async () => {
  const host = await startFilesHost();

  const photo = buildNoisePNG({ width: 400, height: 200 });

  const sent = await host.sendUpload('home', 'fence.png', photo);

  const file = sent.file;

  const stored = await host.service.web.readOpened(file);

  const whole = await host.service.readThreadFile.readPicture('home', file, {
    longEdge: 1568,
    maxBytes: 5_000_000,
  });

  const small = await host.service.readThreadFile.readPicture('home', file, {
    maxBytes: 5_000_000,
    longEdge: 100,
  });

  invariant(stored.kind === 'read' && small.kind === 'picture', 'the upload reads');

  expect(whole).toStrictEqual({
    kind: 'picture',
    mediaType: 'image/png',
    bytes: stored.bytes,
    width: 400,
    height: 200,
  });

  expect([small.width, small.height]).toStrictEqual([100, 50]);
});

test('#readPicture gives the part of the picture that the fit names, enlarged', async () => {
  const host = await startFilesHost();

  const photo = buildNoisePNG({ width: 400, height: 200 });

  const sent = await host.sendUpload('home', 'fence.png', photo);

  const file = sent.file;

  const read = await host.service.readThreadFile.readPicture('home', file, {
    longEdge: 800,
    maxBytes: 5_000_000,
    region: { left: 0.5, top: 0, width: 0.25, height: 0.25 },
  });

  expect(read).toMatchObject({ kind: 'picture', width: 800, height: 400 });
});

test('#readPicture says when a picture is past the size asked for', async () => {
  const host = await startFilesHost();

  const file = await host.writeFile('home', {
    mediaType: 'image/png',
    bytes: buildNoisePNG({ width: 200, height: 200 }),
  });

  const read = await host.service.readThreadFile.readPicture('home', file, {
    longEdge: 1568,
    maxBytes: 20_000,
  });

  expect(read).toStrictEqual({ kind: 'too-big', maxBytes: 20_000 });
});

test('#readPicture gives a damaged record as damaged', async () => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 40, height: 30 }, 'png');
  const file = await host.writeFile('home', { mediaType: 'image/png', bytes: picture });

  await host.seedDamagedFile(file);

  const read = await host.service.readThreadFile.readPicture('home', file, {
    longEdge: 1568,
    maxBytes: 5_000_000,
  });

  expect(read).toStrictEqual({ kind: 'damaged', detail: expect.any(String) });
});

test('#readPicture gives no picture of a file that is forgotten while the picture is made', async () => {
  const host = await startFilesHost();

  // large, so the forget ends while it decodes
  const picture = buildNoisePNG({ width: 1500, height: 1500 });

  const file = await host.writeFile('home', { mediaType: 'image/png', bytes: picture });

  const forgetting: Promise<unknown>[] = [];

  host.outside.at = (moment) => {
    if (moment === 'get') {
      forgetting.push(host.forgetFile(file));
    }

    return Promise.resolve();
  };

  const read = await host.service.readThreadFile.readPicture('home', file, {
    longEdge: 1568,
    maxBytes: 5_000_000,
  });

  await Promise.all(forgetting);

  expect(read).toStrictEqual({ kind: 'missing' });
});

test('#readThumbnail makes a WebP of at most 512 pixels, and keeps none', async () => {
  const host = await startFilesHost();
  const wide = await encodeTestPicture({ width: 1200, height: 600 }, 'png');

  const file = await host.writeFile('home', {
    name: 'wide.png',
    mediaType: 'image/png',
    bytes: wide,
  });

  const read = await host.service.web.readThumbnail(file);

  invariant(read.kind === 'read', `the thumbnail read as ${read.kind}`);

  expect({
    file: read.file,
    size: await new Bun.Image(read.bytes).metadata(),
    held: host.outside.held.size,
  }).toStrictEqual({
    file: {
      id: file,
      name: 'wide.png',
      mediaType: 'image/webp',
      bytes: read.bytes.length,
      durationMs: null,
    },
    size: { width: 512, height: 256, format: 'webp' },
    held: 1,
  });
});

test.each([
  { title: 'a file that is no picture', mediaType: 'text/csv' },
  { title: 'a picture that does not decode', mediaType: 'image/png' },
])('#readThumbnail has none for $title', async (row) => {
  const host = await startFilesHost();
  const file = await host.writeFile('home', { mediaType: row.mediaType });
  const read = await host.service.web.readThumbnail(file);

  expect(read).toStrictEqual({ kind: 'no-thumbnail' });
});

test('#readThumbnail gives a forgotten picture as missing', async () => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 40, height: 30 }, 'png');
  const file = await host.writeFile('home', { mediaType: 'image/png', bytes: picture });

  await host.forgetFile(file);

  const read = await host.service.web.readThumbnail(file);

  expect(read).toStrictEqual({ kind: 'missing' });
});

test('it removes the bytes of no other file once nixie begins to stop, and removes them after the next start', async () => {
  const ctx = await setupTest();

  await ctx.paint();
  await ctx.paint();

  const removing = ctx.holdRemoves();

  await ctx.forgetPainted();

  await removing.reached;

  const stopping = ctx.stop();

  removing.release();

  await stopping;

  const heldAtStop = ctx.outside.held.size;

  await ctx.startAgain();

  await waitForQuiet();

  expect({ heldAtStop, afterStart: ctx.outside.held.size }).toStrictEqual({
    heldAtStop: 1,
    afterStart: 0,
  });
});
