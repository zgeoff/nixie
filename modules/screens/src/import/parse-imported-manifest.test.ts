import { expect, test } from 'bun:test';
import { parseImportedManifest } from './parse-imported-manifest.ts';

test('it keeps the settings and drops the pictures', () => {
  const manifest = parseImportedManifest({
    entry: 'index.html',
    images: ['img-1'],
    sources: [{ url: 'https://tides.example/a', refreshMinutes: 15 }],
  });

  expect(manifest).toStrictEqual({
    entry: 'index.html',
    sources: [{ url: 'https://tides.example/a', refreshMinutes: 15 }],
  });
});

test.each([
  ['a source that is not https', { sources: [{ url: 'http://tides.example/a' }] }],
  ['a source with a sign-in', { sources: [{ url: 'https://me:pw@tides.example/a' }] }],
  ['a source with a #', { sources: [{ url: 'https://tides.example/a#top' }] }],
  ['an entry outside the widget', { entry: '../index.html' }],
  ['a package without an exact version', { packages: ['chart.js@latest'] }],
  ['no settings at all', null],
])('it is null for %s', (_what, value) => {
  expect(parseImportedManifest(value)).toBeNull();
});
