import { expect, test } from 'bun:test';
import { buildFakeFiles } from './build-fake-files.ts';

test('it reads a picture until the test takes it out of the map', async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const held = new Map([['f-1', { name: 'fern.png', mediaType: 'image/png', bytes }]]);

  const files = buildFakeFiles(held);

  const before = await files.readPicture('bed', 'f-1', { longEdge: 1568, maxBytes: 10 });

  held.delete('f-1');

  const after = await files.readInfo('bed', 'f-1');

  expect({ before, after }).toStrictEqual({
    before: { kind: 'picture', mediaType: 'image/png', bytes },
    after: null,
  });
});
