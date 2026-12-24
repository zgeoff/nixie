import { expect, test } from 'bun:test';
import { formatFull } from './format-full.ts';

test.each([
  ['day', '2026-11-05', "It has used today's allowance. It works again on November 5."],
  ['week', '2026-11-09', "It has used this week's allowance. It works again on November 9."],
  ['month', '2026-12-01', "It has used this month's allowance. It works again on December 1."],
  [
    'day',
    null,
    'Its allowance for a day is 0, so this tool is off. Raise the allowance to use it again.',
  ],
] as const)('it says when a tool goes on, for the %s and %s', (period, resetsOn, text) => {
  const allowances = { day: 5, week: null, month: 50 };

  expect(formatFull({ allowances, full: { period, resetsOn, isAfterLoss: false } })).toBe(text);
});

test.each([
  {
    name: 'the day alone',
    period: 'day',
    allowances: { day: 5, week: 10, month: 50 },
    text: "This tool waits for a new day, because nixie can't read every charge. It works again on December 1.",
  },
  {
    name: 'a month beside a day',
    period: 'month',
    allowances: { day: 5, week: null, month: 50 },
    text: "This tool waits for a new month, because nixie can't read every charge. It works again on December 1. To use it sooner, choose No limit for the month. It may then still wait for a new day.",
  },
  {
    name: 'a month beside a week',
    period: 'month',
    allowances: { day: 5, week: 10, month: 50 },
    text: "This tool waits for a new month, because nixie can't read every charge. It works again on December 1. To use it sooner, choose No limit for the month. It may then still wait for a new week.",
  },
  {
    name: 'a month alone',
    period: 'month',
    allowances: { day: null, week: null, month: 50 },
    text: "This tool waits for a new month, because nixie can't read every charge. It works again on December 1. To use it sooner, choose No limit for the month.",
  },
  {
    name: 'a week beside a day',
    period: 'week',
    allowances: { day: 5, week: 10, month: null },
    text: "This tool waits for a new week, because nixie can't read every charge. It works again on December 1. To use it sooner, choose No limit for the week. It may then still wait for a new day.",
  },
] as const)('it says how to use a tool sooner after a lost charge, for $name', (row) => {
  const full = { period: row.period, resetsOn: '2026-12-01', isAfterLoss: true };

  expect(formatFull({ allowances: row.allowances, full })).toBe(row.text);
});
