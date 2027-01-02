import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import {
  addCameraData,
  addEXIFSegment,
  buildMP3Bytes,
  buildOpusBytes,
  buildPNGHeader,
  createOutsideStorage,
  encodeTestPicture,
} from '@heynixie/files/test-utils';
import { createHTTPTransport, createLiveFeeds } from '@heynixie/http-surface';
import { field } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { systemIDs } from '../start/system-ids.ts';
import { buildMockActors } from '../start/test-utils/build-mock-actors.ts';
import { signInDevice } from '../start/test-utils/sign-in-device.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { postTestMessage } from '../test-utils/post-test-message.ts';
import { readTestMessages } from '../test-utils/read-test-messages.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { buildNixieFiles } from './build-nixie-files.ts';

async function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-files-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const started = await startInlineNixie(
    { ...installed, homeZone: 'UTC' },
    {
      clock: systemClock,
      ids: systemIDs,
      log: throwHookFailure,
      code: { runtime: createFakeCodeRuntime(runFakeLines).runtime, image: 'code-test' },
      mountedSecrets: new Set(['trowel-pass-1']),
    },
  );

  invariant(started.kind === 'started', 'the installed store did not start');

  stack.defer(async () => {
    await started.nixie.stop({ graceMs: 0 });
  });

  const nixie = started.nixie;

  const writeUpload = async (name: string, mediaType: string, bytes: Uint8Array) => {
    const made = await nixie.you.actByName('files.upload', {
      mediaType,
      bytes: bytes.length,
    });

    invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

    const file = z.object({ file: z.string() }).parse(made.value).file;

    const stored = await nixie.files.writeUpload(file, { name, bytes });

    invariant(stored.kind === 'stored', `the bytes of ${name} were refused`);

    return file;
  };

  const writePicture = async (name: string) => {
    const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

    return writeUpload(name, 'image/png', picture);
  };

  // nixie takes a recording only while it can listen to one.
  const connectListener = async () => {
    const connected = await nixie.you.act('models.connect', {
      provider: 'gemini',
      key: 'pear-pear-pear-pear',
      label: 'Voice memos',
    });

    invariant(connected.kind === 'done', `the key ended ${connected.kind}`);

    const connectionID = connected.value.connectionID;

    await nixie.you.act('models.allow', { connectionID, purpose: 'recordings' });
    await nixie.you.act('recordings.change', { connectionID });
  };

  const writeRecording = (name: string) => writeUpload(name, 'audio/mpeg', buildMP3Bytes(3));

  const phone = await signInDevice(nixie, 'Phone');
  const laptop = await signInDevice(nixie, 'Laptop');

  const transport = createHTTPTransport({
    openCapability: nixie.openCapability,
    listOffered: nixie.listOffered,
    live: createLiveFeeds({ clock: systemClock, ids: systemIDs, log: () => {} }),
    signIn: nixie.devices,
    readHeadSeq: () => nixie.host.readHeadSeq(),
    readCurrentPreviews: nixie.readCurrentPreviews,
    clock: systemClock,
    sessionRecheckMs: 30_000,
    files: nixie.files,
    finishSignIn: null,
    connections: [],
    framePages: [],
    origin: null,
    log: () => {},
  });

  const makeWeb =
    (token: string) =>
    (path: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);

      headers.set(clientHeaderName, 'test');
      headers.set('authorization', `Bearer ${token}`);

      return transport.answerRequest(
        new Request(`http://nixie.test/rpc/files/${path}`, { ...init, headers }),
      );
    };

  // The web route, for a signed-in phone and a laptop.
  const answerWeb = makeWeb(phone.token);

  const client = buildNixieClient({
    baseURL: 'http://nixie.test',
    fetch: (input, init) => {
      const request = new Request(input, init);

      // a browser says how long a file is
      if (init?.body instanceof Blob) {
        request.headers.set('content-length', String(init.body.size));
      }

      return transport.answerRequest(request);
    },
    headers: { [clientHeaderName]: 'test', authorization: `Bearer ${phone.token}` },
  });

  return {
    client,
    answerWeb,
    answerLaptop: makeWeb(laptop.token),
    signOutPhone: () => nixie.you.act('devices.revoke', { sessionID: phone.sessionID }),
    connectListener,
    writeRecording,
    writePicture,

    // Uploads the pictures, then the recordings, one at a time.
    writeFiles: async (pictures: number, recordings: number) => {
      const files: string[] = [];

      for (let index = 0; index < pictures; index += 1) {
        const file = await writePicture(`bed-${String(index)}.png`);

        files.push(file);
      }

      for (let index = 0; index < recordings; index += 1) {
        const file = await writeRecording(`song-${String(index)}.mp3`);

        files.push(file);
      }

      return files;
    },
    post: (files: readonly string[]) =>
      nixie
        .youOn(phone.sessionID)
        .actByName('conversation.create-thread', { message: 'from the allotment', files }),
    postFromLaptop: (files: readonly string[]) =>
      nixie
        .youOn(laptop.sessionID)
        .actByName('conversation.create-thread', { message: 'from the shed', files }),
    readMessages: () => readTestMessages(nixie.you),
    open: (file: string) => nixie.you.actByName('files.open', { file }),

    // As the conversation's model runs code, which saves each file the program wrote.
    writeCodeFile: async (path: string, text: string) => {
      const ran = await nixie.host
        .capability(getTestAgent(nixie), ['code.run'], {
          cause: [{ type: 'threads.thread', id: 'garden-inbox' }],
        })
        .act('code.run', { language: 'bash', program: `write ${path} ${text}` });

      invariant(ran.kind === 'done' && ran.value.kind === 'ran', `the run ended ${ran.kind}`);

      const [file] = ran.value.files;

      invariant(file !== undefined, 'the run wrote one file');

      return file.fileID;
    },
  };
}

test('it serves a file that code wrote in the conversation to the web, named by its bare name', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeCodeFile('out/beds/harvest.csv', 'parsnip,4');
  const opened = await ctx.answerWeb(file);
  const text = await opened.text();

  expect({
    status: opened.status,
    text,
    type: opened.headers.get('content-type'),
    name: opened.headers.get('content-disposition'),
  }).toStrictEqual({
    status: 200,
    text: 'parsnip,4',
    type: 'application/octet-stream',
    name: "attachment; filename*=UTF-8''harvest.csv",
  });
});

test('it posts a message with 4 pictures and 1 recording, and opens its recording to you', async () => {
  const ctx = await setupTest();

  await ctx.connectListener();

  const pictures = await ctx.writeFiles(4, 0);
  const recording = await ctx.writeRecording('robin.mp3');
  const posted = await ctx.post([...pictures, recording]);
  const opened = await ctx.open(recording);

  expect({ posted: posted.kind, opened }).toStrictEqual({
    posted: 'done',
    opened: {
      kind: 'done',
      actionID: expect.any(String),
      value: { name: 'robin.mp3', mediaType: 'audio/mpeg', bytes: buildMP3Bytes(3).length },
      sources: [{ type: 'files.file', id: recording }],
    },
  });
});

test.each([
  { title: 'a fifth picture', pictures: 5, recordings: 0 },
  { title: 'a second recording', pictures: 0, recordings: 2 },
])('it posts nothing for a message with $title', async (row) => {
  const ctx = await setupTest();

  await ctx.connectListener();

  const files = await ctx.writeFiles(row.pictures, row.recordings);
  const posted = await ctx.post(files);
  const read = await ctx.readMessages();

  expect({ posted, read }).toStrictEqual({
    posted: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'too-many-files', fileID: files.at(-1) },
      sentence: 'Remove some attachments and send the message again.',
    },
    read: { kind: 'done', value: [] },
  });
});

test('it downloads the original uploaded photo once a message names it', async () => {
  const ctx = await setupTest();
  const jpeg = await encodeTestPicture({ width: 2000, height: 1500 }, 'jpeg');

  const located = addEXIFSegment(jpeg, { orientation: 1, note: 'lat 51.5 long -0.12' });
  const photo = addCameraData(located, 12_000_000);

  const uploaded = await ctx.answerWeb('?name=bean.jpg', {
    method: 'POST',
    headers: { 'content-type': 'image/jpeg', 'content-length': String(photo.length) },
    body: photo,
  });

  const body: unknown = await uploaded.json();

  const file = z.object({ file: z.string() }).parse(body).file;

  const before = await ctx.answerWeb(file);

  await ctx.post([file]);

  const opened = await ctx.answerWeb(file);
  const bytes = await opened.bytes();

  expect({
    before: before.status,
    status: opened.status,
    sameBytes: Buffer.from(bytes).equals(photo),
    type: opened.headers.get('content-type'),
    name: opened.headers.get('content-disposition'),
  }).toStrictEqual({
    before: 403,
    status: 200,
    sameBytes: true,
    type: 'image/jpeg',
    name: "attachment; filename*=UTF-8''bean.jpg",
  });
});

test.each([
  {
    name: 'pots.csv',
    type: 'text/csv',
    body: new TextEncoder().encode('pot,size\nclay,small'),
  },
  { name: 'garden.mp3', type: 'audio/mpeg', body: buildMP3Bytes(3) },
])('it uploads and downloads $name byte for byte without a listener', async (row) => {
  const ctx = await setupTest();

  const uploaded = await ctx.answerWeb(`?name=${row.name}`, {
    method: 'POST',
    headers: { 'content-type': row.type, 'content-length': String(row.body.length) },
    body: row.body,
  });

  const response: unknown = await uploaded.json();

  const file = z.object({ file: z.string() }).parse(response).file;

  await ctx.post([file]);

  const opened = await ctx.answerWeb(file);
  const bytes = await opened.bytes();

  expect({
    status: opened.status,
    body: Buffer.from(bytes).equals(row.body),
  }).toStrictEqual({ status: 200, body: true });
});

test.each([
  { title: 'a file past 50 MiB', type: 'text/csv', length: 50 * 1024 * 1024 + 1 },
  {
    title: 'a picture past 25 MiB as it arrives',
    type: 'image/png',
    length: 25 * 1024 * 1024 + 1,
  },
])('it refuses an upload of $title with 403, before reading it', async (row) => {
  const ctx = await setupTest();

  const response = await ctx.answerWeb('?name=bean', {
    method: 'POST',
    headers: { 'content-type': row.type, 'content-length': String(row.length) },
    body: Uint8Array.of(1),
  });

  expect(response.status).toBe(403);
});

test.each([
  {
    title: 'a page that says it is a picture',
    type: 'image/png',
    body: new TextEncoder().encode('<script>'),
    refusal: { kind: 'not-what-it-said' },
  },
  {
    title: 'a picture whose header claims more than 25 million pixels',
    type: 'image/png',
    body: buildPNGHeader({ width: 10_000, height: 8000 }),
    refusal: { kind: 'unreadable' },
  },
  {
    title: 'a picture whose pixels never arrive',
    type: 'image/png',
    body: buildPNGHeader({ width: 100, height: 100 }),
    refusal: { kind: 'unreadable' },
  },
  {
    title: 'a recording of 20 minutes and 1 second',
    type: 'audio/ogg',
    body: buildOpusBytes({ preSkip: 0, lastGranule: 48_000 * 1201 }),
    refusal: { kind: 'too-long', maxDurationMs: 1_200_000 },
  },
])('it refuses an upload of $title with 422 and the reason', async (row) => {
  const ctx = await setupTest();

  await ctx.connectListener();

  const response = await ctx.answerWeb('?name=bean', {
    method: 'POST',
    headers: { 'content-type': row.type, 'content-length': String(row.body.length) },
    body: row.body,
  });

  expect({ status: response.status, body: await response.json() }).toStrictEqual({
    status: 422,
    body: row.refusal,
  });
});

test('it keeps a password that nixie knows out of a file that a code run wrote', async () => {
  const ctx = await setupTest();
  const file = await ctx.writeCodeFile('out/login.txt', 'user:gardener:trowel-pass-1');
  const opened = await ctx.answerWeb(file);
  const text = await opened.text();

  expect(text).toBe('user:gardener:[secret removed]');
});

test('it serves a WebP thumbnail of a picture you uploaded', async () => {
  const ctx = await setupTest();
  const file = await ctx.writePicture('bean.png');

  await ctx.post([file]);

  const opened = await ctx.answerWeb(`${file}?size=thumbnail`);
  const bytes = await opened.bytes();

  expect({
    type: opened.headers.get('content-type'),
    size: await new Bun.Image(bytes).metadata(),
  }).toStrictEqual({ type: 'image/webp', size: { width: 4, height: 3, format: 'webp' } });
});

test('it refuses a message from another session that names an upload of this one', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

  const uploaded = await ctx.answerWeb('?name=bean.png', {
    method: 'POST',
    headers: { 'content-type': 'image/png', 'content-length': String(picture.length) },
    body: picture,
  });

  const body: unknown = await uploaded.json();

  const file = z.object({ file: z.string() }).parse(body).file;

  const posted = await ctx.postFromLaptop([file]);

  expect(posted).toMatchObject({
    kind: 'invalid',
    issues: [{ message: expect.stringContaining('no file you can open has this ID') }],
  });
});

test('it reads a picture that you sent to a thread', async () => {
  const actors = buildMockActors();
  const service = buildNixieFiles(createOutsideStorage().storage, (bytes) => bytes);

  const testHost = await startTestHost({
    features: [],
    services: [service, buildSubjectsService('threads', ['thread', 'message'])],
    actors: [actors.owner],
  });

  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

  const made = await testHost.host
    .capability(actors.owner, ['files.upload'])
    .actByName('files.upload', { mediaType: 'image/png', bytes: picture.length });

  invariant(made.kind === 'done', `the upload ended ${made.kind}`);

  const file = z.object({ file: z.string() }).parse(made.value).file;

  await service.web.writeUpload(file, { name: 'fence.png', bytes: picture });

  const givenFile = field.file();
  const schema = z.toJSONSchema(z.object({ file: givenFile }));

  await testHost.host.writePorts((wired) =>
    service.give(wired, {
      schema,
      value: { file },
      threadID: 'fence',
      message: { type: 'threads.message', id: 'message-1' },
      from: { kind: 'action', action: { actor: actors.owner, cause: [] } },
    }),
  );

  const fit = { longEdge: 1568, maxBytes: 5_000_000 };

  const read = await service.readThreadFile.readPicture(file, fit);

  expect(read).toMatchObject({ kind: 'picture' });
});

test('it takes a picture that the web client uploads, and shows it on the message that names it', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

  const uploaded = await ctx.client.uploadFile(
    new File([picture], 'bed.png', { type: 'image/png' }),
  );

  invariant(uploaded.kind === 'uploaded', 'nixie took the picture');

  const posted = await postTestMessage(
    ctx.client,
    { message: 'What grows here?', files: [uploaded.fileID] },
    { clientActionID: 'press-1' },
  );

  const opened = await ctx.open(uploaded.fileID);

  invariant(opened.kind === 'done', `the open ended ${opened.kind}`);

  expect({ posted: posted.kind, opened: opened.value }).toStrictEqual({
    posted: 'done',
    opened: { name: 'bed.png', mediaType: 'image/png', bytes: expect.any(Number) },
  });
});

test('it tells the web client why it refused a file', async () => {
  const ctx = await setupTest();

  const refused = await ctx.client.uploadFile(
    new File(['no picture at all'], 'bed.png', { type: 'image/png' }),
  );

  expect(refused).toMatchObject({ kind: 'refused', result: { kind: expect.any(String) } });
});

test("it lets neither of two signed-in devices open or post the other's upload, and lets its own device do both", async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

  const uploaded = await ctx.answerWeb('?name=bean.png', {
    method: 'POST',
    headers: { 'content-type': 'image/png', 'content-length': String(picture.length) },
    body: picture,
  });

  const body: unknown = await uploaded.json();

  const file = z.object({ file: z.string() }).parse(body).file;

  const openedByLaptop = await ctx.answerLaptop(file);
  const postedByLaptop = await ctx.postFromLaptop([file]);
  const read = await ctx.readMessages();
  const postedByPhone = await ctx.post([file]);
  const openedByPhone = await ctx.answerWeb(file);

  expect({
    openedByLaptop: openedByLaptop.status,
    postedByLaptop: postedByLaptop.kind,
    messages: read.kind === 'done' ? read.value : read.kind,
    postedByPhone: postedByPhone.kind,
    openedByPhone: openedByPhone.status,
  }).toStrictEqual({
    openedByLaptop: 403,
    postedByLaptop: 'invalid',
    messages: [],
    postedByPhone: 'done',
    openedByPhone: 200,
  });
});

test('it takes nothing more from a device that was signed out after it uploaded a picture', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

  const headers = { 'content-type': 'image/png', 'content-length': String(picture.length) };

  const uploaded = await ctx.answerWeb('?name=bean.png', {
    method: 'POST',
    headers,
    body: picture,
  });

  const body: unknown = await uploaded.json();

  const file = z.object({ file: z.string() }).parse(body).file;

  await ctx.signOutPhone();

  const again = await ctx.answerWeb('?name=pea.png', { method: 'POST', headers, body: picture });
  const posted = await ctx.post([file]);
  const read = await ctx.readMessages();

  expect({ again: again.status, posted, read }).toMatchObject({
    again: 401,
    posted: { kind: 'denied' },
    read: { kind: 'done', value: [] },
  });
});
