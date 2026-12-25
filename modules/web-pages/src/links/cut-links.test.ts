import { expect, test } from 'bun:test';
import { cutLinks } from './cut-links.ts';

test('it leaves out each link past the most links, and keeps the words', () => {
  const linked = {
    parts: ['a', { link: 0 }, 'b', { link: 0 }, 'c', { link: 1 }, 'd'],
    targets: ['https://quay.test/', 'https://tides.test/'],
  };

  expect(cutLinks(linked, { links: 2, targetChars: 1000 }).parts).toStrictEqual([
    'a',
    { link: 0 },
    'b',
    { link: 0 },
    'c',
    'd',
  ]);
});

test('it leaves out each link whose target passes the most characters, and counts a target once', () => {
  const linked = {
    parts: [{ link: 0 }, { link: 1 }, { link: 0 }],
    targets: ['https://quay.test/', 'https://tides.test/'],
  };

  expect(cutLinks(linked, { links: 10, targetChars: 20 }).parts).toStrictEqual([
    { link: 0 },
    { link: 0 },
  ]);
});

test('it counts a target in the form that nixie stores', () => {
  const linked = { parts: ['a', { link: 0 }], targets: ['https://quay.test/ééé'] };

  expect(cutLinks(linked, { links: 10, targetChars: 25 })).toStrictEqual({
    parts: ['a'],
    targets: ['https://quay.test/%C3%A9%C3%A9%C3%A9'],
  });
});
