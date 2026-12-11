import { expect, test } from 'bun:test';
import { applyPlacesSeedPlan } from './apply-places-seed-plan';

test('it takes out each entry the plan removes and puts in each entry it adds', () => {
  const refs = applyPlacesSeedPlan(
    [
      { placeID: 'p1', mark: 'known' },
      { placeID: 'p2', mark: 'self' },
    ],
    {
      adds: [
        {
          placeID: 'p3',
          shortID: 'k3p9m2x7qa',
          key: { kind: 'mail_domain', domain: 'example.org', subdomains: false },
          mark: null,
          name: null,
        },
      ],
      removes: ['p1'],
    },
  );

  expect(refs).toStrictEqual([{ placeID: 'p2', mark: 'self' }]);
});
