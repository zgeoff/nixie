import { expect, test } from 'bun:test';
import { pickChoiceLabel } from './pick-choice-label.ts';

test.each([
  ['approve', { approveLabel: 'Forget note' }, false, 'Forget note'],
  ['approve', {}, false, 'Its own label'],
  ['approve', null, false, 'Its own label'],
  ['reject', { approveLabel: 'Forget note' }, false, 'Its own label'],
  ['reject', {}, true, 'Not now'],
])('it labels %s with %j, on a suggestion: %p', (choice, drawing, isSuggestion, expected) => {
  expect(pickChoiceLabel({ choice, label: 'Its own label' }, drawing, isSuggestion)).toBe(expected);
});
