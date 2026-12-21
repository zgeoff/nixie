import { expect, test } from 'bun:test';
import { buildADTSBytes } from './build-adts-bytes.ts';

test('it builds frames of 200 bytes that each start with a sync word', () => {
  const bytes = buildADTSBytes(3);

  expect([bytes.length, bytes[0], bytes[200], bytes[400]]).toStrictEqual([600, 0xff, 0xff, 0xff]);
});
