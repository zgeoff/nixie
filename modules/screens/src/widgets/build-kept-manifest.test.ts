import { expect, test } from 'bun:test';
import { buildKeptManifest } from './build-kept-manifest.ts';

test('it keeps each source in the form that nixie requests, once', () => {
  expect(
    buildKeptManifest({
      sources: [
        { url: 'https://Tides.example', refreshMinutes: 30 },
        { url: 'https://tides.example/', refreshMinutes: 5 },
      ],
    }),
  ).toStrictEqual({
    manifest: { sources: [{ url: 'https://tides.example/', refreshMinutes: 30 }] },
    problems: [],
  });
});

test.each([
  [
    'a source over http',
    { sources: [{ url: 'http://tides.example/' }] },
    /http:\/\/tides\.example\/ is not an https/u,
  ],
  ['a package with no exact version', { packages: ['chart.js@^4'] }, /chart\.js@\^4/u],
  ['an entry outside the widget', { entry: '../index.html' }, /The entry \.\.\/index\.html/u],
  [
    'a schema of the inputs with an unknown word',
    { inputs: { pattern: 'a' } },
    /inputs has a schema/u,
  ],
  [
    'a schema of an event with an unknown type',
    { events: { open: { type: 'date' } } },
    /open has a schema/u,
  ],
  ['more than 32 KiB', { inputs: { description: 'a'.repeat(33_000) } }, /32 KiB/u],
])('it names %s', (_what, manifest, problem) => {
  expect(buildKeptManifest(manifest).problems).toStrictEqual([expect.stringMatching(problem)]);
});
