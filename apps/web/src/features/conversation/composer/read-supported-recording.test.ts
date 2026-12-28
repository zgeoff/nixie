import { expect, test } from 'bun:test';
import { readSupportedRecording } from './read-supported-recording.ts';

test.each([
  ['heron.m4a', 'audio/x-m4a', 'audio/mp4'],
  ['heron.m4a', 'audio/m4a', 'audio/mp4'],
  ['heron.m4a', 'video/mp4', 'audio/mp4'],
  ['heron.mp4', 'video/mp4', 'audio/mp4'],
  ['heron.wav', 'audio/x-wav', 'audio/wav'],
  ['heron.wav', 'audio/wave', 'audio/wav'],
  ['heron.wav', 'audio/vnd.wave', 'audio/wav'],
  ['heron.mp3', 'audio/mp3', 'audio/mpeg'],
  ['heron.flac', 'audio/x-flac', 'audio/flac'],
  ['heron.aac', 'audio/x-aac', 'audio/aac'],
  ['heron.mp3', '', 'audio/mpeg'],
  ['heron.M4A', '', 'audio/mp4'],
  ['heron.mp4', '', 'audio/mp4'],
  ['heron.wav', '', 'audio/wav'],
  ['heron.ogg', '', 'audio/ogg'],
  ['heron.oga', '', 'audio/ogg'],
  ['heron.flac', '', 'audio/flac'],
  ['heron.aac', '', 'audio/aac'],
  ['heron.m4a', 'application/octet-stream', 'audio/mp4'],
])('it gives %s with the type %p the type %s, and the same bytes', async (name, type, expected) => {
  const read = await readSupportedRecording(
    new File(['reeds'], name, { type, lastModified: 86_400_000 }),
  );

  expect({
    name: read.name,
    type: read.type,
    lastModified: read.lastModified,
    text: await read.text(),
  }).toStrictEqual({ name, type: expected, lastModified: 86_400_000, text: 'reeds' });
});

test.each([
  ['heron.m4a', 'audio/mp4'],
  ['heron.m4a', 'audio/webm'],
  ['heron.mp3', 'text/plain'],
  ['heron', ''],
])('it leaves %s with the type %p as it is', async (name, type) => {
  const file = new File(['reeds'], name, { type });

  const read = await readSupportedRecording(file);

  expect(read).toBe(file);
});

test.each([
  ['heron.mp4', 'video/mp4'],
  ['heron.m4a', 'video/mp4'],
  ['heron.m4a', 'audio/x-m4a'],
  ['heron.mp3', ''],
])('it leaves %s with the type %p as it is when it holds a video', async (name, type) => {
  const file = new File(['ftyp hdlr\0\0\0\0\0\0\0\0soun hdlr\0\0\0\0\0\0\0\0vide'], name, { type });

  const read = await readSupportedRecording(file);

  expect(read).toBe(file);
});

test('it takes an MP4 whose tracks are all sound', async () => {
  const read = await readSupportedRecording(
    new File(['ftyp hdlr\0\0\0\0\0\0\0\0soun vide'], 'heron.mp4', { type: 'video/mp4' }),
  );

  expect(read.type).toBe('audio/mp4');
});
