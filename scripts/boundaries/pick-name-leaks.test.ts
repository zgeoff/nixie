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
        description: 'a package for this test',
        exportKeys: ['.'],
      },
      {
        folder: 'modules/events',
        group: 'modules',
        name: '@heynixie/events',
        tags: ['core'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
      {
        folder: 'modules/alpha',
        group: 'modules',
        name: '@heynixie/alpha',
        tags: ['feature'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
      {
        folder: 'adapters/store-sqlite',
        group: 'adapters',
        name: '@heynixie/store-sqlite',
        tags: ['adapter'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
      {
        folder: 'apps/nixie',
        group: 'apps',
        name: '@heynixie/nixie',
        tags: ['distribution'],
        description: 'a package for this test',
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual({
    folders: ['modules/core/src', 'modules/events/src'],
    names: ['alpha'],
  });
});
