import { expect, test } from 'bun:test';
import { isAlikeSuggestion } from './is-alike-suggestion.ts';

test.each([
  ['an answer it counts is among them, once its words are erased', ['a-1', 'a-2'], true],
  ['it counts none of them', ['a-3'], false],
])('it tells whether a suggestion is alike when %s', (_title, answerIDs, expected) => {
  const alike = { key: 'git status', answerIDs: ['a-2'] };

  expect(isAlikeSuggestion({ made: null, answerIDs }, alike)).toBe(expected);
});

test('it takes a suggestion with the same key as alike, whichever answers it counts', () => {
  const made = {
    alikeKey: 'git status',
    body: { name: 'always desk.run', ruling: 'allow' as const },
    actor: { id: 'assistant', label: 'the assistant' },
    anyArguments: [],
    answers: [],
  };

  expect(
    isAlikeSuggestion({ made, answerIDs: [] }, { key: 'git status', answerIDs: [] }),
  ).toBeTrue();
});
