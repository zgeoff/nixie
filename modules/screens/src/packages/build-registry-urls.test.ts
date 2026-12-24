import { expect, test } from 'bun:test';
import { buildRegistryURLs } from './build-registry-urls.ts';

test.each([
  [
    { name: 'chart.js', version: '4.4.6' },
    'https://registry.npmjs.org/chart.js/4.4.6',
    'https://registry.npmjs.org/chart.js/-/chart.js-4.4.6.tgz',
  ],
  [
    { name: '@moss/ink', version: '1.0.0' },
    'https://registry.npmjs.org/@moss%2Fink/1.0.0',
    'https://registry.npmjs.org/@moss/ink/-/ink-1.0.0.tgz',
  ],
])('it names the document and the tarball of $name', (spec, document, tarball) => {
  expect(buildRegistryURLs(spec)).toStrictEqual({ document, tarball });
});
