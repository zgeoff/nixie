import { expect, test } from 'bun:test';
import { renderEndedLine } from './render-ended-line.ts';

test.each([
  [
    { name: 'Prune roses', state: 'reported' as const, reason: null },
    'The task "Prune roses" finished, and its report stays on its own page.',
  ],
  [
    { name: 'Prune roses', state: 'ended' as const, reason: 'Winter came.' },
    'The task "Prune roses" ended itself: Winter came.',
  ],
  [
    { name: null, state: 'forgotten' as const, reason: null },
    'A task that this one started was removed.',
  ],
])('it says on the page of the starter how a task ended', (news, words) => {
  expect(renderEndedLine(news)).toBe(words);
});
