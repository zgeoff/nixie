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

  return {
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
