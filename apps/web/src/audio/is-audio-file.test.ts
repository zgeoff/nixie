import { expect, test } from 'bun:test';
import { isAudioFile } from './is-audio-file';

test.each([
  ['a file with an audio type', new File([], 'memo', { type: 'audio/mpeg' })],
  ['an MP3 that the browser gives no type', new File([], 'Song.MP3')],
  ['an M4A that the browser gives no type', new File([], 'memo.m4a')],
  [
    'an audio-only MP4 that the browser types as video',
    new File([], 'recording.mp4', { type: 'video/mp4' }),
  ],
  ['an audio-only MP4 that the browser gives no type', new File([], 'recording.mp4')],
])('#isAudioFile accepts %s', (_name, file) => {
  expect(isAudioFile(file)).toBeTrue();
});

test.each([
  ['an image', new File([], 'cover.jpg', { type: 'image/jpeg' })],
  ['a file with no type and no audio name', new File([], 'notes.txt')],
])('#isAudioFile refuses %s', (_name, file) => {
  expect(isAudioFile(file)).toBeFalse();
});
