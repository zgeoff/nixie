import { expect, test } from 'bun:test';
import { pickNameLeaks } from './pick-name-leaks.ts';

test('it checks the src folder of each core package for the name of each feature package', () => {
  expect(
    pickNameLeaks([
      {
        folder: 'packages/core',
        group: 'packages',
        name: '@heynixie/core',
        tags: ['core'],
        exportKeys: ['.'],
      },
      {
        folder: 'packages/events',
        group: 'packages',
        name: '@heynixie/events',
        tags: ['core'],
        exportKeys: ['.'],
      },
      {
        folder: 'packages/alpha',
        group: 'packages',
        name: '@heynixie/alpha',
        tags: ['feature'],
        exportKeys: ['.'],
      },
      {
        folder: 'packages/store-sqlite',
        group: 'packages',
        name: '@heynixie/store-sqlite',
        tags: ['adapter'],
        exportKeys: ['.'],
      },
      {
        folder: 'distributions/nixie',
        group: 'distributions',
        name: '@heynixie/nixie',
        tags: ['distribution'],
        exportKeys: ['.'],
      },
    ]),
  ).toStrictEqual({
    folders: ['packages/core/src', 'packages/events/src'],
    names: ['alpha'],
  });
});
