import { expect, test } from 'bun:test';
import { renderLimitedSummary } from './render-limited-summary.ts';

test.each([
  {
    title: 'one message whose sender a reply will not wake',
    limited: { count: 1, cause: 'a message from "Critic"', canReplyWake: false },
    words:
      '1 message from "Planner" arrived after the exchange reached its limit, so it did not wake you. You woke for a message from "Critic", so a reply from you will not wake "Planner".',
  },
  {
    title: 'several messages whose sender a reply will wake',
    limited: { count: 3, cause: 'a timer', canReplyWake: true },
    words:
      '3 messages from "Planner" arrived after the exchange reached its limit, so they did not wake you. Oldest first. You woke for a timer, so a reply from you will wake "Planner".',
  },
])('it tells a thread at the wake limit of $title', (row) => {
  expect(renderLimitedSummary({ sender: '"Planner"', ...row.limited })).toBe(row.words);
});
