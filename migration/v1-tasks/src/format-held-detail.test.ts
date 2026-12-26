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
    { ...row.task, isOff: false, lostHolds: ['the connections of each tool (mail.send: k7)'] },
    Date.parse('2026-03-02T08:00:00Z'),
  );

  expect(detail).toEndWith(row.end);
});

test.each([
  {
    title: 'only turned off',
    trigger: { schedule: { every: 'day' } },
    lostHolds: [],
    expected:
      'created as a task and paused, because it was turned off in v1. To turn it on, resume it on its page',
  },
  {
    title: 'turned off, and held to more than v2 can hold it to',
    trigger: null,
    lostHolds: ['the accounts of each tool', "the account k7, which didn't come over"],
    expected:
      "created as a task and paused, because it was turned off in v1, and v2 can't hold it to the accounts of each tool or to the account k7, which didn't come over. Check on its page what it may do, then resume it there",
  },
  {
    title: 'turned off, at an only time to come',
    trigger: { at: '2026-03-02T09:00:00Z' },
    lostHolds: [],
    expected:
      'created as a task and paused, because it was turned off in v1. To turn it on, resume it on its page before 2026-03-02T09:00:00Z, its only time, or it ends without running',
  },
  {
    title: 'turned off, at an only time that has passed',
    trigger: { at: '2026-03-02T07:00:00Z' },
    lostHolds: [],
    expected:
      'created as a task, but it was turned off in v1, so it arrives paused. Its only time, 2026-03-02T07:00:00Z, has passed, so it ends without running. Create it again to run it',
  },
])('it says why a task arrives paused when it was $title', (row) => {
  const detail = formatHeldDetail(
    { list: 'applied', detail: 'created as a task', taskID: 'tides' },
    { trigger: row.trigger, isOngoing: false, isOff: true, lostHolds: row.lostHolds },
    Date.parse('2026-03-02T08:00:00Z'),
  );

  expect(detail).toBe(row.expected);
});
