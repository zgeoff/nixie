import { expect, test } from 'bun:test';
import { collectWatchedFileMarkers } from './collect-watched-file-markers.ts';
import type { WebModule } from './types.ts';

test.each([
  ['code.read-sent' as const, ['code']],
  ['rules.list' as const, []],
  ['threads.list-waits' as const, []],
])('it collects for the operation %p the modules %p', (operation, expected) => {
  const modules: readonly WebModule<string>[] = [
    {
      name: 'code',
      watches: [{ eventKindPrefix: 'code.', operations: ['code.read-sent'] }],
      markFiles: () => Promise.resolve(new Map()),
    },
    {
      name: 'rules',
      watches: [{ eventKindPrefix: 'rules.', operations: ['rules.list'] }],
    },
    { name: 'garden', markFiles: () => Promise.resolve(new Map()) },
  ];

  expect(collectWatchedFileMarkers(modules, operation)).toStrictEqual(expected);
});
