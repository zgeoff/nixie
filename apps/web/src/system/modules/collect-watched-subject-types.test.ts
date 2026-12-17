import { expect, test } from 'bun:test';
import { collectWatchedSubjectTypes } from './collect-watched-subject-types.ts';

test.each([
  ['rules.rule-changed', ['rules.rule']],
  ['tasks.task-renamed', ['tasks.task']],
  ['notebook.note-written', []],
  [null, ['rules.rule', 'tasks.task']],
])('it collects for the event kind %p the subject types %p', (eventKind, expected) => {
  const modules = [
    {
      name: 'rules',
      watches: [{ eventKindPrefix: 'rules.', operations: ['rules.list' as const] }],
      subjects: { types: ['rules.rule'], name: () => Promise.resolve(null) },
    },
    {
      name: 'tasks',
      watches: [{ eventKindPrefix: 'tasks.', operations: [] }],
      subjects: { types: ['tasks.task'], name: () => Promise.resolve(null) },
    },
    { name: 'notebook', watches: [{ eventKindPrefix: 'notebook.', operations: [] }] },
  ];

  expect(collectWatchedSubjectTypes(modules, eventKind)).toStrictEqual(expected);
});
