import { expect, test } from 'bun:test';
import { formatLinkMark } from '@heynixie/page-text';
import { buildMarkedPage } from './build-marked-page.ts';

test('it marks each link, and lists each target once', () => {
  const page = '[a](https://a.test/) [b](https://b.test/) [again](https://a.test/)';

  expect(buildMarkedPage(new TextEncoder().encode(page), 100)).toStrictEqual({
    text: `a ${formatLinkMark(0)} b ${formatLinkMark(1)} again ${formatLinkMark(0)}`,
    links: ['https://a.test/', 'https://b.test/'],
    isCut: false,
  });
});

test('it cuts a page at the limit', () => {
  expect(buildMarkedPage(new TextEncoder().encode('High water'), 4)).toStrictEqual({
    text: 'High',
    links: [],
    isCut: true,
  });
});
