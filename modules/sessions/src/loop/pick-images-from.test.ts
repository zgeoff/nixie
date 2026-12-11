import { expect, test } from 'bun:test';
import { buildMockInputAddedRecord } from '@heynixie/models/test-utils';
import { pickImagesFrom } from './pick-images-from';

test('it gives 0 for a transcript with no images record', () => {
  expect(pickImagesFrom([buildMockInputAddedRecord({ sequence: 3 })])).toBe(0);
});

test('it gives the first record of the newest images record', () => {
  const transcript = [
    buildMockInputAddedRecord({ sequence: 5, payload: { source: 'images', from: 2 } }),
    buildMockInputAddedRecord({ sequence: 9, payload: { source: 'images', from: 7 } }),
    buildMockInputAddedRecord({ sequence: 10 }),
  ];

  expect(pickImagesFrom(transcript)).toBe(7);
});
