import { expect, test } from 'bun:test';
import { buildMP4Bytes } from './build-mp4-bytes.ts';

test('it builds a file type box before a movie box that holds the movie header', () => {
  const text = String.fromCodePoint(...buildMP4Bytes({ timescale: 1000, duration: 5000 }));

  expect(text).toMatch(/ftyp.*moov.*mvhd/su);
});
