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

test.each([
  {
    url: 'https://marrowfat-kept-7.ads.test/',
    text: '',
    refusal: 'the request names a host that holds one of nixie’s secrets',
  },
  { url: 'https://marrowfat-kept-7.shop.test/', text: '', refusal: null },
  { url: 'https://ads.test/marrowfat-kept-7', text: 'marrowfat-kept-7', refusal: null },
])(
  'it finds a typed value without its capitals in the host of $url, unless it is for that site',
  (row) => {
    const scrub = createSecretScrub();

    scrub.add('Marrowfat-Kept-7');

    const typed = {
      forms: scrub.buildForms('Marrowfat-Kept-7'),
      origins: ['https://marrowfat-kept-7.shop.test'],
    };

    const refusal = findLeavingRefusal({ held: [typed], scrub }, { url: row.url, text: row.text });

    expect(refusal).toBe(row.refusal);
  },
);
