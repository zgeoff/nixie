import { expect, test } from 'bun:test';
import { formatMessageWhen } from './format-message-when.ts';

test.each([
  {
    name: 'a message with no written time',
    message: { atMs: Date.parse('2026-10-14T07:36:00Z') },
    expected: 'Wed 14 Oct, 18:36, Sydney',
  },
  {
    name: 'a message exactly 2 minutes late',
    message: {
      atMs: Date.parse('2026-10-14T07:36:00Z'),
      writtenAtMs: Date.parse('2026-10-14T07:34:00Z'),
    },
    expected: 'Wed 14 Oct, 18:36, Sydney',
  },
  {
    name: 'a message written after it came',
    message: {
      atMs: Date.parse('2026-10-14T07:36:00Z'),
      writtenAtMs: Date.parse('2026-10-14T09:00:00Z'),
    },
    expected: 'Wed 14 Oct, 18:36, Sydney',
  },
  {
    name: 'a message typed earlier the same day',
    message: {
      atMs: Date.parse('2026-10-14T07:36:00Z'),
      writtenAtMs: Date.parse('2026-10-13T21:12:00Z'),
    },
    expected: 'typed 08:12, sent Wed 14 Oct, 18:36, Sydney',
  },
  {
    name: 'a message typed the day before',
    message: {
      atMs: Date.parse('2026-10-14T07:36:00Z'),
      writtenAtMs: Date.parse('2026-10-13T11:40:00Z'),
    },
    expected: 'typed Tue 13 Oct, 22:40, sent Wed 14 Oct, 18:36, Sydney',
  },
  {
    name: 'a message typed the year before',
    message: {
      atMs: Date.parse('2027-01-01T07:36:00Z'),
      writtenAtMs: Date.parse('2026-12-30T11:40:00Z'),
    },
    expected: 'typed Wed 30 Dec 2026, 22:40, sent Fri 1 Jan, 18:36, Sydney',
  },
  {
    name: 'a late message from another zone',
    message: {
      atMs: Date.parse('2026-10-14T07:36:00Z'),
      writtenAtMs: Date.parse('2026-10-14T06:12:00Z'),
      zone: 'Europe/Lisbon',
    },
    expected: 'typed 07:12, sent Wed 14 Oct, 08:36, Lisbon',
  },
  {
    name: 'a late message whose zone nobody knows',
    message: {
      atMs: Date.parse('2026-10-14T07:36:00Z'),
      writtenAtMs: Date.parse('2026-10-13T21:12:00Z'),
      zone: 'Moon/Base',
    },
    expected: 'typed 08:12, sent Wed 14 Oct, 18:36, Sydney',
  },
])('it shows $name', (row) => {
  expect(formatMessageWhen(row.message, 'Australia/Sydney', row.message.atMs)).toBe(row.expected);
});
