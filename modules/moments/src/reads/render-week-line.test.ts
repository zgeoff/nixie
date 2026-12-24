import { expect, test } from 'bun:test';
import { renderWeekLine } from './render-week-line.ts';

test.each([
  { byConversation: 0, byTasks: 0, waiting: 0, line: 'Moments kept this week: 0.' },
  {
    byConversation: 2,
    byTasks: 1,
    waiting: 1,
    line: 'Moments kept this week: 3 (2 by you, 1 by another of your tasks). 1 is waiting for a reflection.',
  },
  {
    byConversation: 0,
    byTasks: 2,
    waiting: 2,
    line: 'Moments kept this week: 2 (2 by your other tasks). 2 are waiting for a reflection.',
  },
  { byConversation: 1, byTasks: 0, waiting: 0, line: 'Moments kept this week: 1 (1 by you).' },
])('it says: $line', (row) => {
  const line = renderWeekLine({
    total: row.byConversation + row.byTasks,
    byConversation: row.byConversation,
    byTasks: row.byTasks,
    waitingForReflection: row.waiting,
  });

  expect(line).toBe(row.line);
});
