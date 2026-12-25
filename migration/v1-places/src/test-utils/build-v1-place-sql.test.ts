import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildV1PlaceSQL } from './build-v1-place-sql.ts';

test('it builds both place tables and fills them, with a known site as the default', () => {
  const v1 = createV1TestSource({
    records: [],
    extraSQL: buildV1PlaceSQL(
      [
        {
          placeID: 'p-1',
          shortID: 'aa1',
          addedSequence: 6,
          domain: 'shop.example',
          name: "Robin's",
        },
      ],
      ['p-2'],
    ),
  });

  onTestFinished(() => {
    v1.close();
  });

  expect({
    places: v1.source.all('SELECT place_id, kind, trust, name, domain, subdomains FROM places'),
    removals: v1.source.all('SELECT place_id FROM place_removals'),
  }).toStrictEqual({
    places: [
      {
        place_id: 'p-1',
        kind: 'site',
        trust: 'known',
        name: "Robin's",
        domain: 'shop.example',
        subdomains: expect.anything(),
      },
    ],
    removals: [{ place_id: 'p-2' }],
  });
});
