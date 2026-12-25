import { expect, test } from 'bun:test';
import { parseImportedManifest } from './parse-imported-manifest.ts';

test('it keeps the settings and drops the pictures', () => {
  const imported = parseImportedManifest(
    {
      entry: 'index.html',
      images: ['img-1'],
      sources: [{ url: 'https://tides.example/a', refreshMinutes: 15 }],
    },
    () => true,
  );

  expect(imported).toStrictEqual({
    manifest: {
      entry: 'index.html',
      sources: [{ url: 'https://tides.example/a', refreshMinutes: 15 }],
    },
    lost: [],
  });
});

test.each([
  ['a source that is not https', { sources: [{ url: 'http://tides.example/a' }] }, 'sources'],
  ['a source with a sign-in', { sources: [{ url: 'https://me:pw@tides.example/a' }] }, 'sources'],
  ['a source with a #', { sources: [{ url: 'https://tides.example/a#top' }] }, 'sources'],
  ['an entry outside the widget', { entry: '../index.html' }, 'entry'],
  ['a package without an exact version', { packages: ['chart.js@latest'] }, 'packages'],
  ['inputs of another shape', { inputs: 7 }, 'inputs'],
])('it drops %s, names the setting, and keeps the others', (_what, setting, name) => {
  expect(parseImportedManifest({ description: 'Tides', ...setting }, () => true)).toStrictEqual({
    manifest: { description: 'Tides' },
    lost: [name],
  });
});

test('it drops the sources when one of them is no site on the internet', () => {
  const imported = parseImportedManifest(
    {
      entry: 'index.html',
      sources: [{ url: 'https://tides.example/a' }, { url: 'https://boathouse/a' }],
    },
    (origin) => origin !== 'https://boathouse',
  );

  expect(imported).toStrictEqual({ manifest: { entry: 'index.html' }, lost: ['sources'] });
});

test('it repeats no name of a setting that nixie does not know', () => {
  const imported = parseImportedManifest({ 'pond-code': 1, 'reef-code': 2 }, () => true);

  expect(imported).toStrictEqual({ manifest: {}, lost: ['one that nixie has no name for'] });
});

test('it drops every setting when together they are longer than nixie takes', () => {
  const long = { type: 'object', description: 'x'.repeat(20 * 1024) };
  const imported = parseImportedManifest({ inputs: long, events: { tide: long } }, () => true);

  expect(imported).toStrictEqual({ manifest: {}, lost: ['inputs', 'events'] });
});
