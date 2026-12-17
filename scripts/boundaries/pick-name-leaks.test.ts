import { expect, test } from 'bun:test';
import { pickNameLeaks } from './pick-name-leaks.ts';

test('it checks the src folder of each core package for the name of each feature package', () => {
  expect(
    pickNameLeaks([
      {
        folder: 'modules/core',
        group: 'modules',
        name: '@heynixie/core',
        tags: ['core'],
        exportKeys: ['.'],
      },
      {
        folder: 'modules/events',
        group: 'modules',
        name: '@heynixie/events',
        tags: ['core'],
        exportKeys: ['.'],
      },
      {
        folder: 'modules/alpha',
        group: 'modules',
        name: '@heynixie/alpha',
        tags: ['feature'],
        exportKeys: ['.'],
      },
      {
        folder: 'adapters/store-sqlite',
        group: 'adapters',
        name: '@heynixie/store-sqlite',
        tags: ['adapter'],
        exportKeys: ['.'],
      },
      {
        folder: 'apps/nixie',
        group: 'apps',
        name: '@heynixie/nixie',
        tags: ['distribution'],
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual({
    folders: ['modules/core/src', 'modules/events/src'],
    names: ['alpha'],
  });
});
