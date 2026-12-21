import { expect, test } from 'bun:test';
import { buildMP3Bytes } from './build-mp3-bytes.ts';

test('it builds frames of 417 bytes that each start with a sync word', () => {
  const bytes = buildMP3Bytes(1);

  expect([bytes.length % 417, bytes[0], bytes[1], bytes[417], bytes[418]]).toStrictEqual([
    0, 0xff, 0xfb, 0xff, 0xfb,
  ]);
});

test('it builds about one second of frames per second asked for', () => {
  expect(buildMP3Bytes(10).length / 417).toBeWithin(382, 387);
});
