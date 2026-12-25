import { expect, test } from 'bun:test';
import { gunzipSync } from 'node:zlib';
import { buildPackageTarball } from './build-package-tarball.ts';

test('it builds an archive that holds each path as it was given', () => {
  const archive = gunzipSync(buildPackageTarball([{ path: 'package/../a.js', content: 'moss' }]));

  const text = new TextDecoder().decode(archive);

  expect([text.startsWith('package/../a.js'), text.includes('moss')]).toStrictEqual([true, true]);
});
