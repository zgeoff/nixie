import { expect, test } from 'bun:test';
import { buildUnpricedProfiles } from './build-unpriced-profiles.ts';

test('it leaves out each price and keeps everything else', () => {
  const profiles = buildUnpricedProfiles({
    sketch: {
      provider: 'orchard',
      model: 'orchard-ink',
      editReferences: 0,
      dollars: { '1024x1024': 0.02, '1536x1024': 0.03, '1024x1536': null },
    },
    poster: { provider: 'meadow', model: 'meadow-paint' },
  });

  expect(profiles).toStrictEqual({
    sketch: { provider: 'orchard', model: 'orchard-ink', editReferences: 0 },
    poster: { provider: 'meadow', model: 'meadow-paint' },
  });
});
