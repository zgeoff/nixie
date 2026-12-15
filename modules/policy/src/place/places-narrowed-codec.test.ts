import { expect, test } from 'bun:test';
import { placesNarrowedCodec } from './places-narrowed-codec';

test.each(['read', 'act'] as const)(
  'it decodes a notice that an older release stored at %s',
  (trust) => {
    const payload = { shortID: 'k3p9m2x7qa', callID: 'call-1', trust };

    expect(placesNarrowedCodec.decode(payload)).toStrictEqual(payload);
  },
);
