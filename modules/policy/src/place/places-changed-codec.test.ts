import { expect, test } from 'bun:test';
import { placesChangedCodec } from './places-changed-codec';

test.each(['read', 'act'] as const)(
  'it decodes a record that an older release stored at %s',
  (trust) => {
    expect(placesChangedCodec.decode({ placeID: 'place-1', trust })).toStrictEqual({
      placeID: 'place-1',
      trust,
    });
  },
);
