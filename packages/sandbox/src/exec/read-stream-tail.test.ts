import { expect, test } from 'bun:test';
import { readStreamTail } from './read-stream-tail.ts';

test('it keeps the last bytes of output past the limit and counts every byte', async () => {
  const collected = await readStreamTail(
    new Blob(['first ', 'second ', 'final error']).stream(),
    11,
  );

  expect(collected).toStrictEqual({
    bytes: new TextEncoder().encode('final error'),
    totalBytes: 24,
    isCut: true,
  });
});

test('it keeps the tail of one chunk larger than the limit', async () => {
  const collected = await readStreamTail(new Blob(['abcdefghij']).stream(), 4);

  expect(collected).toStrictEqual({
    bytes: new TextEncoder().encode('ghij'),
    totalBytes: 10,
    isCut: true,
  });
});

test('it keeps output under the limit whole', async () => {
  const collected = await readStreamTail(new Blob(['he', 'llo']).stream(), 100);

  expect(collected).toStrictEqual({
    bytes: new TextEncoder().encode('hello'),
    totalBytes: 5,
    isCut: false,
  });
});
