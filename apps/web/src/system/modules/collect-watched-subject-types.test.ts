import { expect, test } from 'bun:test';
import { collectWatchedSubjectTypes } from './collect-watched-subject-types.ts';

test.each([
  ['rules.list' as const, ['rules.rule']],
  ['tasks.list' as const, ['tasks.task']],
  ['notebook.list' as const, []],
])('it collects for the operation %p the subject types %p', (operation, expected) => {
  const modules = [
    {
      name: 'rules',
      watches: [{ eventKindPrefix: 'rules.', operations: ['rules.list' as const] }],
      subjects: { types: ['rules.rule'], name: () => Promise.resolve(null) },
    },
    {
      name: 'tasks',
      watches: [{ eventKindPrefix: 'tasks.', operations: ['tasks.list' as const] }],
      subjects: { types: ['tasks.task'], name: () => Promise.resolve(null) },
    },
    {
      name: 'notebook',
      watches: [{ eventKindPrefix: 'notebook.', operations: ['notebook.list' as const] }],
    },
  ];

  expect(collectWatchedSubjectTypes(modules, operation)).toStrictEqual(expected);
});
