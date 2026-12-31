import { expect, test } from 'bun:test';
import { collectWatchedSubjectTypes } from './collect-watched-subject-types.ts';
import type { WebModule } from './types.ts';

test.each([
  ['rules.list' as const, ['rules.rule']],
  ['threads.list-waits' as const, ['threads.wait']],
  ['notebook.list' as const, ['notebook']],
])('it collects for the operation %p the subject types %p', (operation, expected) => {
  const modules: readonly WebModule<string>[] = [
    {
      name: 'rules',
      watches: [{ eventKindPrefix: 'rules.', operations: ['rules.list'] }],
      subjects: { types: ['rules.rule'], name: () => Promise.resolve(null) },
    },
    {
      name: 'triggers',
      watches: [{ eventKindPrefix: 'threads.', operations: ['threads.list-waits'] }],
      subjects: { types: ['threads.wait'], name: () => Promise.resolve(null) },
    },
    {
      name: 'notebook',
      watches: [{ eventKindPrefix: 'notebook.', operations: ['notebook.list'] }],
    },
  ];

  expect(collectWatchedSubjectTypes(modules, operation)).toStrictEqual(expected);
});
