import { expect, test } from 'bun:test';
import { renderStartedEnded } from './render-started-ended.ts';

test.each([
  [
    { name: 'Prune roses', state: 'finished' as const, reason: null },
    'The task "Prune roses", which you started, finished and said nothing.',
  ],
  [
    { name: 'Prune roses', state: 'reported' as const, reason: null },
    'The task "Prune roses", which you started, finished, and its report stays on its own page.',
  ],
  [
    { name: 'Prune roses', state: 'ended' as const, reason: 'Winter came.' },
    'The task "Prune roses", which you started, ended itself: Winter came.',
  ],
  [
    { name: null, state: 'forgotten' as const, reason: null },
    'A task that you started was removed.',
  ],
])('it says how a task ended with no report', (news, words) => {
  expect(renderStartedEnded(news)).toBe(words);
});
