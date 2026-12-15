import { expect, test } from 'bun:test';
import { placesAddedCodec } from './places-added-codec';

test.each(['read', 'act'] as const)(
  'it decodes a record that an older release stored at %s',
  (trust) => {
    const payload = {
      placeID: 'place-1',
      shortID: 'k3p9m2x7qa',
      kind: 'site' as const,
      trust,
      addedBy: 'card' as const,
      domain: 'tickets.example.com',
      subdomains: false,
    };

    expect(placesAddedCodec.decode(payload)).toStrictEqual(payload);
  },
);
