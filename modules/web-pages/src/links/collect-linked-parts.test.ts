import { expect, test } from 'bun:test';
import { formatLinkMark } from '@heynixie/page-text';
import { collectLinkedParts } from './collect-linked-parts.ts';

test('it marks each URL that a plain text writes out, without the punctuation after it', () => {
  expect(
    collectLinkedParts({
      text: 'See https://tides.test/a, then (http://gulls.test/b).',
      links: [],
    }),
  ).toStrictEqual({
    parts: ['See ', { link: 0 }, ', then (', { link: 1 }, ').'],
    targets: ['https://tides.test/a', 'http://gulls.test/b'],
  });
});

test('it keeps the marks that a text has, and numbers a written URL after them', () => {
  expect(
    collectLinkedParts({
      text: `Tides ${formatLinkMark(0)} or https://gulls.test/b`,
      links: ['https://tides.test/a'],
    }),
  ).toStrictEqual({
    parts: ['Tides ', { link: 0 }, ' or ', { link: 1 }],
    targets: ['https://tides.test/a', 'https://gulls.test/b'],
  });
});

test('it shows a link once whose own text is its URL', () => {
  expect(
    collectLinkedParts({
      text: `Open https://tides.test/a ${formatLinkMark(0)} today`,
      links: ['https://tides.test/a'],
    }),
  ).toStrictEqual({
    parts: ['Open ', ' ', { link: 0 }, ' today'],
    targets: ['https://tides.test/a'],
  });
});

test('it keeps both when a link shows one URL and goes to another', () => {
  expect(
    collectLinkedParts({
      text: `https://bank.test/ ${formatLinkMark(0)}`,
      links: ['https://gulls.test/b'],
    }),
  ).toStrictEqual({
    parts: [{ link: 1 }, ' ', { link: 0 }],
    targets: ['https://gulls.test/b', 'https://bank.test/'],
  });
});

test('it leaves a text with no link as it is', () => {
  expect(collectLinkedParts({ text: 'Low water at 4.', links: [] })).toStrictEqual({
    parts: ['Low water at 4.'],
    targets: [],
  });
});

test('it takes a link whose target is no URL', () => {
  expect(
    collectLinkedParts({ text: `https://tides.test/a ${formatLinkMark(0)}`, links: ['tides'] }),
  ).toStrictEqual({
    parts: [{ link: 1 }, ' ', { link: 0 }],
    targets: ['tides', 'https://tides.test/a'],
  });
});
