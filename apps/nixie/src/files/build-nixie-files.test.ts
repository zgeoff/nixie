import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from '@heynixie/files/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { FILES_PATH, answerFile } from '../transport/files/answer-file.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-files-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const started = await startNixieHost(
    { ...installed, zone: 'UTC' },
    {
      clock: systemClock,
      ids: systemIDs,
      onCommitHookError: (error: unknown) => {
        throw error;
      },
    },
  );

  invariant(started.kind === 'started', 'the installed store did not start');
  onTestFinished(() => started.nixie.stop());

  const nixie = started.nixie;

  const writeUpload = async (name: string, mediaType: string, bytes: Uint8Array) => {
    const made = await nixie.you.actUnchecked('files.upload', {
      name,
      mediaType,
      bytes: bytes.length,
    });

    invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

    const file = z.object({ file: z.string() }).parse(made.value).file;

    const stored = await nixie.files.writeUpload(file, bytes);

    invariant(stored === 'stored', `the bytes of ${name} were refused`);

    return file;
  };

  const writePicture = (name: string) => writeUpload(name, 'image/png', PNG);

  const writeRecording = (name: string) =>
    writeUpload(name, 'audio/mpeg', Uint8Array.from([0xff, 0xfb, 1, 2]));

  // The web route, for a signed-in phone.
  const answerWeb = (path: string, init: RequestInit = {}) =>
    answerFile(
      nixie.files,
      nixie.you,
      { kind: 'signed-in', caller: { sessionID: 'phone', tokenSource: 'bearer', token: 'tkn' } },
      new Request(`http://nixie.test${FILES_PATH}${path}`, init),
    );

  return {
    answerWeb,
    writeRecording,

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
      nixie.you.actUnchecked('conversation.post', { text: 'from the allotment', files }),
    readMessages: () => nixie.you.act('conversation.read', {}),
    open: (file: string) => nixie.you.actUnchecked('files.open', { file }),
  };
}

test('it posts a message with 4 pictures and 1 recording, and opens its recording to you', async () => {
  const ctx = await setupTest();
  const pictures = await ctx.writeFiles(4, 0);
  const recording = await ctx.writeRecording('robin.mp3');
  const posted = await ctx.post([...pictures, recording]);
  const opened = await ctx.open(recording);

  expect({ posted: posted.kind, opened }).toStrictEqual({
    posted: 'done',
    opened: {
      kind: 'done',
      actionID: expect.any(String),
      value: { name: 'robin.mp3', mediaType: 'audio/mpeg', bytes: 4 },
      sources: [
        { type: 'files.file', id: recording },
        { type: 'conversation.message', id: expect.any(String) },
      ],
    },
  });
});

test.each([
  { title: 'a fifth picture', pictures: 5, recordings: 0 },
  { title: 'a second recording', pictures: 0, recordings: 2 },
])('it posts nothing for a message with $title', async (row) => {
  const ctx = await setupTest();
  const files = await ctx.writeFiles(row.pictures, row.recordings);
  const posted = await ctx.post(files);
  const read = await ctx.readMessages();

  expect({ posted, read }).toStrictEqual({
    posted: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'too-many-files', fileID: files.at(-1) },
      sentence: 'The message holds more files of one kind than a message takes.',
    },
    read: { kind: 'done', actionID: expect.any(String), value: [], sources: [] },
  });
});

test('it serves a picture uploaded on the web as an attachment, once a message names it', async () => {
  const ctx = await setupTest();

  const uploaded = await ctx.answerWeb('?name=bean.png', {
    method: 'POST',
    headers: { 'content-type': 'image/png', 'content-length': String(PNG.length) },
    body: PNG,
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
    bytes,
    type: opened.headers.get('content-type'),
    name: opened.headers.get('content-disposition'),
  }).toStrictEqual({
    before: 403,
    status: 200,
    bytes: PNG,
    type: 'image/png',
    name: "attachment; filename*=UTF-8''bean.png",
  });
});

test.each([
  { title: 'a type nixie takes no files of', type: 'text/html', body: PNG, status: 403 },
  {
    title: 'a page that says it is a picture',
    type: 'image/png',
    body: new TextEncoder().encode('<script>'),
    status: 422,
  },
  {
    title: 'a picture that is too big',
    type: 'image/png',
    body: new Uint8Array(5 * 1024 * 1024 + 1),
    status: 403,
  },
])('it refuses an upload of $title', async (row) => {
  const ctx = await setupTest();

  const response = await ctx.answerWeb('?name=bean', {
    method: 'POST',
    headers: { 'content-type': row.type, 'content-length': String(row.body.length) },
    body: row.body,
  });

  expect(response.status).toBe(row.status);
});
