import { expect, test } from 'bun:test';
import { buildNpmManifest } from './build-npm-manifest.ts';

test('it writes the version, the built entry, and each dependency by its own version', () => {
  const manifest = buildNpmManifest({
    source: {
      name: '@example/shelf',
      version: '0.0.0',
      private: true,
      description: 'keeps books',
      exports: { '.': './src/index.ts' },
      dependencies: { zod: 'catalog:', '@example/cloud': 'catalog:' },
      devDependencies: { 'tiny-invariant': 'catalog:' },
    },
    catalog: { zod: '4.6.7', '@example/cloud': '3.2.1', 'tiny-invariant': '1.3.3' },
    peers: { '@example/cloud': '>=3 <4' },
    folder: 'libs/shelf',
    version: '1.2.3',
  });

  expect(manifest).toStrictEqual({
    name: '@example/shelf',
    version: '1.2.3',
    description: 'keeps books',
    license: 'MIT',
    repository: {
      type: 'git',
      url: 'git+https://github.com/zgeoff/nixie.git',
      directory: 'libs/shelf',
    },
    type: 'module',
    sideEffects: false,
    exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
    files: ['dist'],
    dependencies: { zod: '4.6.7' },
    peerDependencies: { '@example/cloud': '>=3 <4' },
  });
});

test('it refuses a package that depends on one of the repository', () => {
  expect(() =>
    buildNpmManifest({
      source: { name: '@example/shelf', dependencies: { '@example/lamp': 'workspace:*' } },
      catalog: {},
      peers: {},
      folder: 'libs/shelf',
      version: '1.2.3',
    }),
  ).toThrowWithMessage(Error, "libs/shelf depends on @example/lamp, which npm can't install");
});
