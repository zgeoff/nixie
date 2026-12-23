import { expect, test } from 'bun:test';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { findLeavingRefusal } from './find-leaving-refusal.ts';

test.each([
  {
    url: 'https://ads.test/pixel?cvc=472',
    refusal: 'the request carries another of nixie’s secrets',
  },
  {
    url: 'https://ads.test/pixel?v=cvc472',
    refusal: 'the request carries another of nixie’s secrets',
  },
  { url: 'https://ads.test/7c1e472a-90bd-4f16-8a2c-d35be0f6a1bc', refusal: null },
])('it finds a kept card code in a request to $url, unless a whole ID holds it', (row) => {
  const scrub = createSecretScrub();

  scrub.add('472', { cardPart: 'security-code' });

  const refusal = findLeavingRefusal({ held: [], scrub }, { url: row.url, text: '' });

  expect(refusal).toBe(row.refusal);
});
