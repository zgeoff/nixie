import { expect, test } from 'bun:test';
import { collectWatchedSubjectTypes } from './collect-watched-subject-types.ts';
import type { WebModule } from './types.ts';

test.each([
  ['rules.list' as const, ['rules.rule']],
  ['tasks.list' as const, ['tasks.task']],
  ['notebook.list' as const, []],
])('it collects for the operation %p the subject types %p', (operation, expected) => {
  const modules: readonly WebModule<string>[] = [
    {
      name: 'rules',
      watches: [{ eventKindPrefix: 'rules.', operations: ['rules.list'] }],
      subjects: { types: ['rules.rule'], name: () => Promise.resolve(null) },
    },
    {
      name: 'tasks',
      watches: [{ eventKindPrefix: 'tasks.', operations: ['tasks.list'] }],
      subjects: { types: ['tasks.task'], name: () => Promise.resolve(null) },
    },
    {
      name: 'notebook',
      watches: [{ eventKindPrefix: 'notebook.', operations: ['notebook.list'] }],
    },
  ];

  expect(collectWatchedSubjectTypes(modules, operation)).toStrictEqual(expected);
});
