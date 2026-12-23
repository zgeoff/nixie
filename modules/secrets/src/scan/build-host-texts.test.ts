import { expect, test } from 'bun:test';
import { buildHostTexts } from './build-host-texts.ts';

test.each([
  { address: 'https://ROWS.Beans.test:8443/Path', texts: ['rows.beans.test', 'rows.beans.test'] },
  { address: 'https://%EF%BD%82eans.test/', texts: ['beans.test', 'beans.test'] },
  { address: 'https://CRÈME.test/', texts: ['xn--crme-6oa.test', 'crème.test'] },
  { address: 'rows of beans', texts: [] },
])('it gives the host of $address as a lookup gets it, and written out', (row) => {
  expect(buildHostTexts(row.address)).toStrictEqual(row.texts);
});
