import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { readUpload } from './read-upload.ts';

function setupTest() {
  const folder = createTempDir('nixie-verify-upload').path;

  const writeUpload = (name: string, text: string): string => {
    const path = join(folder, name);

    writeFileSync(path, text);

    return path;
  };

  return { writeUpload };
}

test.each([
  ['heron.wav', 'audio/wav'],
  ['heron.WAV', 'audio/wav'],
  ['heron.m4a', 'audio/mp4'],
  ['heron.M4A', 'audio/mp4'],
  ['heron.mp4', 'audio/mp4'],
  ['heron.flac', 'audio/flac'],
  ['heron.aac', 'audio/aac'],
  ['heron.mp3', 'audio/mpeg'],
  ['heron.ogg', 'audio/ogg'],
  ['heron.oga', 'audio/ogg'],
  ['heron.png', 'image/png'],
])('it gives %s the type %s, with its name and bytes', async (name, mediaType) => {
  const ctx = setupTest();
  const path = ctx.writeUpload(name, 'reeds');

  const upload = await readUpload(path);

  expect(upload).toStrictEqual({ name, mediaType, bytes: btoa('reeds') });
});

test.each([
  ['heron.webm', 'video/webm'],
  ['heron.weba', 'audio/webm'],
  ['heron.m4v', 'video/x-m4v'],
  ['heron.ogv', 'video/ogg'],
  ['heron', 'application/octet-stream'],
])('it gives %s the type %s, which nixie refuses', async (name, mediaType) => {
  const ctx = setupTest();
  const path = ctx.writeUpload(name, 'reeds');

  const upload = await readUpload(path);

  expect(upload.mediaType).toBe(mediaType);
});

test.each([
  ['heron.mp4', 'video/mp4'],
  ['heron.m4a', 'audio/x-m4a'],
])('it gives %s the type %s, which nixie refuses, when it holds a video', async (name, type) => {
  const ctx = setupTest();
  const path = ctx.writeUpload(name, 'ftyp hdlr\0\0\0\0\0\0\0\0soun hdlr\0\0\0\0\0\0\0\0vide');

  const upload = await readUpload(path);

  expect(upload.mediaType).toBe(type);
});

test('it takes an MP4 whose tracks are all sound', async () => {
  const ctx = setupTest();
  const path = ctx.writeUpload('heron.mp4', 'ftyp hdlr\0\0\0\0\0\0\0\0soun vide');

  const upload = await readUpload(path);

  expect(upload.mediaType).toBe('audio/mp4');
});
