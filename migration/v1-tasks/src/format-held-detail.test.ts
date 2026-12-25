import { expect, test } from 'bun:test';
import { formatHeldDetail } from './format-held-detail';

test.each([
  {
    title: 'a schedule',
    task: { trigger: { schedule: { every: 'day' } }, isOngoing: false },
    end: 'then resume it there',
  },
  {
    title: 'an only time to come',
    task: { trigger: { at: '2026-03-02T09:00:00Z' }, isOngoing: false },
    end: 'then resume it there before 2026-03-02T09:00:00Z, its only time, or it ends without running',
  },
  {
    title: 'an only time of a task that keeps its context',
    task: { trigger: { at: '2026-03-02T09:00:00Z' }, isOngoing: true },
    end: 'then resume it there',
  },
  {
    title: 'an only time that has passed',
    task: { trigger: { at: '2026-03-02T07:00:00Z' }, isOngoing: false },
    end: 'has passed, so it ends without running. Create it again to run it',
  },
])('it says what becomes of a paused task with $title', (row) => {
  const detail = formatHeldDetail(
    { list: 'applied', detail: 'created as a task', taskID: 'tides' },
    { ...row.task, lostHolds: ['its list of skills (tides)'] },
    Date.parse('2026-03-02T08:00:00Z'),
  );

  expect(detail).toEndWith(row.end);
});
