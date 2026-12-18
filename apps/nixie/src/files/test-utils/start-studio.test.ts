import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEY_TABLES } from '@heynixie/events';
import { PNG } from '@heynixie/files/test-utils';
import { COPY_FILES, restoreStoreCopy, writeStoreCopy } from '@heynixie/store-sqlite';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makeToolSurface } from '../../tools/make-tool-surface.ts';
import { createHTTPTransport } from '../../transport/create-http-transport.ts';
import { buildUpload } from './build-upload.ts';
import { createFolderStorage } from './create-folder-storage.ts';
import { startStudio } from './start-studio.ts';

type Studio = Awaited<ReturnType<typeof startStudio>>;

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-studio-'));
  const bytesFolder = join(folder, 'bytes');

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const clock = createFakeClock({ startMs: 1000 });

  const start = async (name: string, isOutside = false) => {
    const studio = await startStudio({
      path: join(folder, name),
      clock,
      ...(isOutside ? { storage: createFolderStorage(bytesFolder) } : {}),
    });

    onTestFinished(async () => {
      await studio.host.stop();
    });

    return studio;
  };

  // The web surface, where each token is a session of its own.
  const openWeb = (studio: Studio, reach: Readonly<Record<string, readonly string[]>>) => {
    const transport = createHTTPTransport({
      sessions: {
        check: (token) =>
          Promise.resolve({
            kind: 'live',
            sessionID: token,
            capability: studio
              .you([{ type: 'shed.sitting', id: token }])
              .narrowUnchecked(reach[token] ?? [], []),
          }),
        enrol: () => Promise.resolve({ kind: 'stopped' }),
        signOut: () => Promise.resolve({ kind: 'stopped' }),
      },
      liveConnections: [],
      framePages: [],
      files: studio.files.web,
      previewOperation: 'none',
      readHeadSeq: () => studio.host.readHeadSeq(),
      presence: null,
      clock,
      sessionRecheckMs: 60_000,
      printFailure: () => {},
    });

    return (token: string, path: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);

      headers.set('authorization', `Bearer ${token}`);
      headers.set('x-nixie-client', 'test');

      return transport.answerRequest(
        new Request(`http://nixie.test/rpc/files/${path}`, { ...init, headers }),
      );
    };
  };

  return {
    clock,
    start,
    openWeb,

    // Uploads a picture from the phone's session, and returns its ID.
    sendPicture: async (web: ReturnType<typeof openWeb>) => {
      const response = await web('phone', '?name=bean.png', buildUpload('image/png', PNG));
      const body: unknown = await response.json();

      return z.object({ file: z.string() }).parse(body).file;
    },
    readFolder: () => readdirSync(bytesFolder),
    copy: (studio: Studio, name: string, takenAtMs: number) =>
      writeStoreCopy(studio.store, {
        folder: join(folder, name),
        copyID: name,
        takenAtMs,
        apart: KEY_TABLES,
      }),
    restore: (data: string, keys: string) =>
      restoreStoreCopy({
        dataPath: join(folder, data, COPY_FILES.data),
        apartPath: join(folder, keys, COPY_FILES.apart),
        apart: KEY_TABLES,
        storePath: join(folder, 'restored.db'),
      }),
  };
}

test('it turns an upload into a file once the message that names it is delivered', async () => {
  const ctx = setupTest();

  const studio = await ctx.start('nixie.db');

  const web = ctx.openWeb(studio, { phone: ['files.upload', 'files.open'] });

  const fileID = await ctx.sendPicture(web);
  const before = await web('phone', fileID);

  const delivered = await studio.tell(
    'home',
    [{ type: 'shed.sitting', id: 'phone' }],
    'what is this?',
    [fileID],
  );

  const after = await web('phone', fileID);
  const shown = await studio.files.ofThread.readBytes('home', fileID);

  expect({ before: before.status, delivered: delivered.kind, after: after.status }).toStrictEqual({
    before: 404,
    delivered: 'accepted',
    after: 200,
  });

  const body = await after.bytes();

  expect({
    bytes: body,
    type: after.headers.get('content-type'),
    name: after.headers.get('content-disposition'),
  }).toStrictEqual({
    bytes: PNG,
    type: 'image/png',
    name: "attachment; filename*=UTF-8''bean.png",
  });

  expect(shown).toMatchObject({ kind: 'read', bytes: PNG });
});

test('it takes four pictures in a message, and delivers nothing with a fifth', async () => {
  const ctx = setupTest();

  const studio = await ctx.start('nixie.db');

  const web = ctx.openWeb(studio, { phone: ['files.upload', 'files.open'] });
  const phone = [{ type: 'shed.sitting', id: 'phone' }];

  const pictures = await Promise.all(Array.from({ length: 5 }, () => ctx.sendPicture(web)));
  const five = await studio.tell('home', phone, 'five', pictures);
  const four = await studio.tell('home', phone, 'four', pictures.slice(0, 4));

  expect({ five, four: four.kind }).toStrictEqual({
    five: { kind: 'too-many-files', fileID: pictures[4] ?? '' },
    four: 'accepted',
  });
});

test('it forgets one picture of a message, with its name, and keeps the rest', async () => {
  const ctx = setupTest();

  const studio = await ctx.start('nixie.db', true);

  const web = ctx.openWeb(studio, { phone: ['files.upload', 'files.open'] });
  const phone = [{ type: 'shed.sitting', id: 'phone' }];

  const kept = await ctx.sendPicture(web);
  const forgotten = await ctx.sendPicture(web);

  await studio.tell('home', phone, 'two beans', [kept, forgotten]);

  const forgot = await studio.you().act('files.forget', { file: forgotten });
  const again = await studio.you().act('files.forget', { file: forgotten });

  await waitFor(() => {
    ctx.clock.advance(60_000);

    expect(ctx.readFolder()).toStrictEqual([kept]);
  });

  const keptPage = await web('phone', kept);
  const forgottenPage = await web('phone', forgotten);
  const day = await studio.you().act('kernel.activity', {});

  expect({
    forgot: forgot.kind,
    again: again.kind,
    kept: keptPage.status,
    forgotten: forgottenPage.status,
    dayNamesIt: JSON.stringify(day).includes('bean.png'),
  }).toStrictEqual({
    forgot: 'done',
    again: 'refused',
    kept: 200,
    forgotten: 404,
    dayNamesIt: false,
  });
});

test('it leaves the bytes of an upload that the original kept after the copy was taken', async () => {
  const ctx = setupTest();

  const studio = await ctx.start('nixie.db', true);

  const web = ctx.openWeb(studio, { phone: ['files.upload', 'files.open'] });

  const fileID = await ctx.sendPicture(web);

  await ctx.copy(studio, 'during', 1000);
  await studio.tell('home', [{ type: 'shed.sitting', id: 'phone' }], 'look', [fileID]);
  await ctx.copy(studio, 'after', 2000);
  await studio.host.stop();
  await ctx.restore('during', 'after');

  // Started twice before the user lets it go on, as a machine that restarts would.
  const restored = await ctx.start('restored.db', true);

  await restored.host.stop();

  const again = await ctx.start('restored.db', true);

  await waitFor(async () => {
    const noted = await again.readFileIDs();

    expect(noted).toStrictEqual([]);
  });

  await again.you().act('kernel.resume', {});

  ctx.clock.advance(2 * 60 * 60 * 1000);

  await again.host.stop();

  expect(ctx.readFolder()).toStrictEqual([fileID]);
});

test('it will not let another session claim an upload', async () => {
  const ctx = setupTest();

  const studio = await ctx.start('nixie.db');

  const web = ctx.openWeb(studio, { phone: ['files.upload', 'files.open'] });

  const fileID = await ctx.sendPicture(web);

  const laptop = [{ type: 'shed.sitting', id: 'laptop' }];

  const refused = await studio.tell('home', laptop, 'mine', [fileID]);

  expect(refused).toStrictEqual({
    kind: 'no-file',
    fileID,
  });
});

test('it removes an upload that no message claims', async () => {
  const ctx = setupTest();

  const studio = await ctx.start('nixie.db', true);

  const web = ctx.openWeb(studio, { phone: ['files.upload', 'files.open'] });

  const fileID = await ctx.sendPicture(web);

  expect(ctx.readFolder()).toStrictEqual([fileID]);

  await waitFor(() => {
    ctx.clock.advance(2 * 60 * 60 * 1000);

    expect(ctx.readFolder()).toStrictEqual([]);
  });
});

test.each([
  ['a type nixie takes no files of', 'text/html', PNG, 403],
  ['a page that says it is a picture', 'image/png', new TextEncoder().encode('<script>'), 422],
  ['a picture that is too big', 'image/png', new Uint8Array(5 * 1024 * 1024 + 1), 403],
])('it refuses %s', async (_name, type, body, status) => {
  const ctx = setupTest();

  const studio = await ctx.start('nixie.db');

  const web = ctx.openWeb(studio, { phone: ['files.upload', 'files.open'] });

  const response = await web('phone', '?name=bean', buildUpload(type, body));

  expect(response.status).toBe(status);
});

test('it gives no file to a session whose column has none', async () => {
  const ctx = setupTest();

  const studio = await ctx.start('nixie.db');

  const web = ctx.openWeb(studio, { phone: ['files.upload', 'files.open'], wall: [] });

  const fileID = await ctx.sendPicture(web);

  await studio.tell('home', [{ type: 'shed.sitting', id: 'phone' }], 'look', [fileID]);

  const opened = await web('wall', fileID);
  const sent = await web('wall', '?name=bean.png', buildUpload('image/png', PNG));

  expect([opened.status, sent.status]).toStrictEqual([404, 403]);
});

test('it keeps what a program wrote in its sandbox, and passes it to another thread', async () => {
  const ctx = setupTest();

  const studio = await ctx.start('nixie.db');
  const ran = await studio.inThread('task', 'mill.run', { words: 'beans' });

  invariant(ran.kind === 'done', `the mill ended ${JSON.stringify(ran)}`);

  const [fileID = ''] = z.object({ files: z.array(z.string()) }).parse(ran.value).files;

  const before = await studio.files.ofThread.readInfo('home', fileID);

  await studio.pass('task', 'home', 'here is the flour', [fileID]);

  const after = await studio.files.ofThread.readBytes('home', fileID);

  expect(before).toBeNull();

  expect(after).toMatchObject({
    kind: 'read',
    file: { name: 'flour.txt' },
    bytes: new TextEncoder().encode('ground beans'),
  });
});

test('it shows the model a picture its operation marks, and only describes any other file', async () => {
  const ctx = setupTest();

  const studio = await ctx.start('nixie.db');

  const surface = makeToolSurface({
    gate: null,
    shortIDs: studio.host.shortIDs,
    zone: () => 'UTC',
    files: studio.files.ofThread,
    collectResultMarks: null,
  })({
    capability: studio.host.capabilityAllExcept({ id: 'assistant', label: 'the assistant' }, [], {
      cause: [{ type: 'threads.thread', id: 'home' }],
    }),
  });

  const runUse = (name: string, input: unknown) =>
    surface.use({
      threadID: 'home',
      toolUseID: `use-${name}`,
      name,
      input,
      seen: [],
      seenMarks: [],
      signal: new AbortController().signal,
    });

  const painted = await runUse('shed_paint', { subject: 'beans' });
  const ran = await runUse('mill_run', { words: 'beans' });

  const [pictureID = ''] = painted.pictures ?? [];

  const shortID = await studio.host.shortIDs.readShortID({ type: 'files.file', id: pictureID });
  const looked = await runUse('shed_look', { file: shortID });

  const [shown = '', ...name] = painted.text.split('\n');

  expect(JSON.parse(shown)).toStrictEqual({
    picture: {
      file: shortID,
      name: expect.stringContaining('text from outside nixie'),
      mediaType: 'image/png',
      bytes: 8,
    },
  });

  // Whoever sent a file named it, so its name is fenced as outside text.
  expect(name).toStrictEqual([
    expect.stringContaining('source="untrusted" field="picture.name"'),
    'beans.png',
    expect.stringContaining('</tool-result'),
  ]);

  expect({ pictures: ran.pictures, text: ran.text }).toStrictEqual({
    pictures: undefined,
    text: expect.stringContaining('"mediaType":"text/plain","bytes":12'),
  });

  expect(looked.text).toContain('beans.png');
});

test.each([
  ['in its own store', false],
  ['outside it', true],
])(
  'it opens old files after a restore, and none forgotten since, with bytes %s',
  async (_name, isOutside) => {
    const ctx = setupTest();

    const studio = await ctx.start('nixie.db', isOutside);

    const paint = async () => {
      const painted = await studio.inThread('home', 'shed.paint', { subject: 'beans' });

      invariant(painted.kind === 'done', `painting ended ${JSON.stringify(painted)}`);

      return z.object({ picture: z.string() }).parse(painted.value).picture;
    };

    const kept = await paint();
    const forgotten = await paint();

    await ctx.copy(studio, 'old', 1000);

    const later = await paint();
    const sitting = await studio.readSittingOf(forgotten);

    await studio.host.writePorts((wired) => studio.shed.forget(wired, sitting));
    await ctx.copy(studio, 'new', 2000);
    await studio.host.stop();
    await ctx.restore('old', 'new');

    const restored = await ctx.start('restored.db', isOutside);

    await restored.you().actUnchecked('kernel.resume', {}, {});

    const reads = await Promise.all(
      [kept, forgotten, later].map((fileID) => restored.files.ofThread.readBytes('home', fileID)),
    );

    expect(reads.map((read) => read.kind)).toStrictEqual(['read', 'missing', 'missing']);

    const left = isOutside ? ctx.readFolder().toSorted() : [];
    const expected = isOutside ? [kept, later].toSorted() : [];

    // The restored store has no note of the later file, so it leaves those bytes alone.
    expect(left).toStrictEqual(expected);
  },
);
