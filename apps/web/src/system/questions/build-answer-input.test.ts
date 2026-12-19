import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildAnswerInput } from './build-answer-input.ts';

test.each([
  ['reject', { note: 'Not the bean bed.' }],
  ['approve', {}],
])('it sends the note with %s only when the choice takes one', (choice, expected) => {
  const question = buildMockQuestion();

  expect(buildAnswerInput(question, { choice }, [], '  Not the bean bed. ')).toStrictEqual({
    questionID: 'question-1',
    choice,
    seenDescriptionVersion: 'version-1',
    ...expected,
  });
});

test('it sends the time and the note with a later', () => {
  const question = buildMockQuestion();

  expect(
    buildAnswerInput(
      question,
      { choice: 'later', laterUntilMs: 1_900_000_000_000 },
      [],
      'After the rain.',
    ),
  ).toStrictEqual({
    questionID: 'question-1',
    choice: 'later',
    seenDescriptionVersion: 'version-1',
    note: 'After the rain.',
    laterUntilMs: 1_900_000_000_000,
  });
});

test('it leaves out an empty note', () => {
  const question = buildMockQuestion();

  expect(buildAnswerInput(question, { choice: 'reject' }, [], '   ')).toStrictEqual({
    questionID: 'question-1',
    choice: 'reject',
    seenDescriptionVersion: 'version-1',
  });
});

test.each([
  [true, { edits: [{ path: ['bed'], value: 'Beans' }] }],
  [false, {}],
])('it sends edits with an approval whose choice takes edits: %p', (takesEdits, expected) => {
  const question = buildMockQuestion({
    choices: [
      { choice: 'approve', label: 'Water', ...(takesEdits ? { takesEdits } : {}) },
      { choice: 'reject', label: 'Reject' },
    ],
  });

  expect(
    buildAnswerInput(question, { choice: 'approve' }, [{ path: ['bed'], value: 'Beans' }], ''),
  ).toStrictEqual({
    questionID: 'question-1',
    choice: 'approve',
    seenDescriptionVersion: 'version-1',
    ...expected,
  });
});

test('it names no description version when nixie could not draw one', () => {
  const question = buildMockQuestion({ description: { kind: 'failed' } });

  expect(buildAnswerInput(question, { choice: 'reject' }, [], '')).toStrictEqual({
    questionID: 'question-1',
    choice: 'reject',
    seenDescriptionVersion: null,
  });
});
