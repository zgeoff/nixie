import { expect, test } from 'bun:test';
import { renderPackageMap } from './render-package-map.ts';

test('it renders each package by folder kind and tag, with what it holds and its subpaths', () => {
  const map = renderPackageMap(
    [
      {
        folder: 'modules/reminders',
        group: 'modules',
        name: '@heynixie/reminders',
        description: 'reminders',
        tags: ['feature'],
        exportKeys: ['.'],
      },
      {
        folder: 'libs/wire',
        group: 'libs',
        name: '@heynixie/wire',
        description: 'frames',
        tags: ['lib'],
        exportKeys: ['.'],
      },
      {
        folder: 'modules/events',
        group: 'modules',
        name: '@heynixie/events',
        description: 'the event log',
        tags: ['core'],
        exportKeys: ['.', './test-utils'],
      },
    ],
    [
      { tag: 'lib', allow: ['lib'] },
      { tag: 'core', allow: ['core', 'lib'] },
      { tag: 'feature', allow: ['core', 'lib'] },
    ],
  );

  expect(map.packages).toBe(
    [
      '| Package             | Tag     | Holds         | Subpaths beside `.` |',
      '| ------------------- | ------- | ------------- | ------------------- |',
      '| `modules/events`    | core    | the event log | `./test-utils`      |',
      '| `modules/reminders` | feature | reminders     |                     |',
      '| `libs/wire`         | lib     | frames        |                     |',
    ].join('\n'),
  );
});

test('it renders each tag with its folders, marking a folder that reserves it', () => {
  const map = renderPackageMap(
    [],
    [
      { tag: 'lib', allow: ['lib'] },
      { tag: 'core', allow: ['core', 'lib'] },
    ],
  );

  expect(map.tags).toBe(
    [
      '| Tag    | Folder               | May depend on |',
      '| ------ | -------------------- | ------------- |',
      '| `lib`  | `libs/`              | lib           |',
      '| `core` | `modules/`, reserved | core, lib     |',
    ].join('\n'),
  );
});
