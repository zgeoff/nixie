import { expect, test } from 'bun:test';
import { renderPackageMap } from './render-package-map.ts';

test('it renders each package by folder and kind, with what it holds and its subpaths', () => {
  const map = renderPackageMap(
    [
      {
        folder: 'modules/reminders',
        group: 'modules',
        name: '@heynixie/reminders',
        description: 'reminders',
        kind: 'feature',
        exportKeys: ['.'],
        dependencyNames: [],
      },
      {
        folder: 'libs/wire',
        group: 'libs',
        name: '@heynixie/wire',
        description: 'frames',
        kind: 'lib',
        exportKeys: ['.'],
        dependencyNames: [],
      },
      {
        folder: 'modules/events',
        group: 'modules',
        name: '@heynixie/events',
        description: 'the event log',
        kind: 'core',
        exportKeys: ['.', './test-utils'],
        dependencyNames: [],
      },
    ],
    { zones: {}, edges: [] },
  );

  expect(map.packages).toBe(
    [
      '| Package             | Kind    | Holds         | Subpaths beside `.` |',
      '| ------------------- | ------- | ------------- | ------------------- |',
      '| `modules/events`    | core    | the event log | `./test-utils`      |',
      '| `modules/reminders` | feature | reminders     |                     |',
      '| `libs/wire`         | lib     | frames        |                     |',
    ].join('\n'),
  );
});

test('it renders each edge that lists what a package may import, with its folders', () => {
  const map = renderPackageMap([], {
    zones: {
      lib: ['libs/**'],
      core: ['modules/{events,kernel}{,/**}'],
    },
    edges: [
      { name: 'lib', from: ['lib'], allow: ['lib'] },
      { name: 'core', from: ['core'], allow: ['core', 'lib'] },
      { name: 'by-path', from: ['lib'] },
    ],
  });

  expect(map.edges).toBe(
    [
      '| Edge   | Files in                  | May import |',
      '| ------ | ------------------------- | ---------- |',
      '| `lib`  | `libs/`                   | lib        |',
      '| `core` | `modules/{events,kernel}` | core, lib  |',
    ].join('\n'),
  );
});
