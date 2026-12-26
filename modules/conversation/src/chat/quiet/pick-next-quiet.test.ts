import { expect, test } from 'bun:test';
import { pickNextQuiet } from './pick-next-quiet.ts';
import type { NextQuiet, QuietFacts } from './pick-next-quiet.ts';
import type { QuietMatch } from './quiet-match.ts';

// 2027-03-02 is a Tuesday. London's clocks go forward at 01:00 on 28 March 2027 and back at 02:00 on
// 31 October 2027. Sydney is 11 hours ahead of UTC in March.
test.each<{ name: string; match: QuietMatch; facts: QuietFacts; expected: NextQuiet }>([
  {
    name: "the opening of tonight's window when the user wrote hours before it",
    match: { from: '01:00', to: '05:00', quietMinutes: 30 },
    facts: {
      afterMs: Date.parse('2027-03-02T20:00:00Z'),
      lastMessageAtMs: Date.parse('2027-03-02T18:00:00Z'),
      zone: 'Europe/London',
    },
    expected: {
      atMs: Date.parse('2027-03-03T01:00:00Z'),
      closesAtMs: Date.parse('2027-03-03T05:00:00Z'),
    },
  },
  {
    name: '30 minutes after a message sent inside the window',
    match: { from: '01:00', to: '05:00', quietMinutes: 30 },
    facts: {
      afterMs: Date.parse('2027-03-03T01:00:00Z'),
      lastMessageAtMs: Date.parse('2027-03-03T02:10:00Z'),
      zone: 'Europe/London',
    },
    expected: {
      atMs: Date.parse('2027-03-03T02:40:00Z'),
      closesAtMs: Date.parse('2027-03-03T05:00:00Z'),
    },
  },
  {
    name: 'the next window when the quiet would come as this one closes',
    match: { from: '01:00', to: '05:00', quietMinutes: 30 },
    facts: {
      afterMs: Date.parse('2027-03-03T01:00:00Z'),
      lastMessageAtMs: Date.parse('2027-03-03T04:30:00Z'),
      zone: 'Europe/London',
    },
    expected: {
      atMs: Date.parse('2027-03-04T01:00:00Z'),
      closesAtMs: Date.parse('2027-03-04T05:00:00Z'),
    },
  },
  {
    name: 'now inside an open window when the user never wrote',
    match: { from: '01:00', to: '05:00', quietMinutes: 30 },
    facts: {
      afterMs: Date.parse('2027-03-03T03:15:00Z'),
      lastMessageAtMs: null,
      zone: 'Europe/London',
    },
    expected: {
      atMs: Date.parse('2027-03-03T03:15:00Z'),
      closesAtMs: Date.parse('2027-03-03T05:00:00Z'),
    },
  },
  {
    name: 'a moment past midnight in a window that opened the day before',
    match: { from: '22:00', to: '02:00', quietMinutes: 60 },
    facts: {
      afterMs: Date.parse('2027-03-02T22:00:00Z'),
      lastMessageAtMs: Date.parse('2027-03-02T23:45:00Z'),
      zone: 'Europe/London',
    },
    expected: {
      atMs: Date.parse('2027-03-03T00:45:00Z'),
      closesAtMs: Date.parse('2027-03-03T02:00:00Z'),
    },
  },
  {
    name: 'the moment the clocks jump past an opening they skip',
    match: { from: '01:30', to: '05:00', quietMinutes: 30 },
    facts: {
      afterMs: Date.parse('2027-03-27T12:00:00Z'),
      lastMessageAtMs: Date.parse('2027-03-27T12:00:00Z'),
      zone: 'Europe/London',
    },
    expected: {
      atMs: Date.parse('2027-03-28T01:00:00Z'),
      closesAtMs: Date.parse('2027-03-28T04:00:00Z'),
    },
  },
  {
    name: 'the next window past one that lies whole in the time the clocks skip',
    match: { from: '01:10', to: '01:20', quietMinutes: 5 },
    facts: {
      afterMs: Date.parse('2027-03-27T12:00:00Z'),
      lastMessageAtMs: null,
      zone: 'Europe/London',
    },
    expected: {
      atMs: Date.parse('2027-03-29T00:10:00Z'),
      closesAtMs: Date.parse('2027-03-29T00:20:00Z'),
    },
  },
  {
    name: 'a window past midnight whose 2 ends both lie in the time the clocks skip',
    match: { from: '01:20', to: '01:10', quietMinutes: 5 },
    facts: {
      afterMs: Date.parse('2027-03-28T00:30:00Z'),
      lastMessageAtMs: Date.parse('2027-03-28T00:58:00Z'),
      zone: 'Europe/London',
    },
    expected: {
      atMs: Date.parse('2027-03-28T01:03:00Z'),
      closesAtMs: Date.parse('2027-03-29T00:10:00Z'),
    },
  },
  {
    name: 'a window an hour longer on the night the clocks go back',
    match: { from: '00:30', to: '05:00', quietMinutes: 30 },
    facts: {
      afterMs: Date.parse('2027-10-30T12:00:00Z'),
      lastMessageAtMs: Date.parse('2027-10-30T12:00:00Z'),
      zone: 'Europe/London',
    },
    expected: {
      atMs: Date.parse('2027-10-30T23:30:00Z'),
      closesAtMs: Date.parse('2027-10-31T05:00:00Z'),
    },
  },
  {
    name: 'the next day the window names, past the days it leaves out',
    match: { from: '01:00', to: '05:00', quietMinutes: 30, byDay: ['sun'] },
    facts: {
      afterMs: Date.parse('2027-03-02T20:00:00Z'),
      lastMessageAtMs: Date.parse('2027-03-02T18:00:00Z'),
      zone: 'Europe/London',
    },
    expected: {
      atMs: Date.parse('2027-03-07T01:00:00Z'),
      closesAtMs: Date.parse('2027-03-07T05:00:00Z'),
    },
  },
  {
    name: 'a window past midnight on the day it opened, not the day it closes',
    match: { from: '22:00', to: '02:00', quietMinutes: 60, byDay: ['tue'] },
    facts: {
      afterMs: Date.parse('2027-03-03T00:30:00Z'),
      lastMessageAtMs: Date.parse('2027-03-02T12:00:00Z'),
      zone: 'Europe/London',
    },
    expected: {
      atMs: Date.parse('2027-03-03T00:30:00Z'),
      closesAtMs: Date.parse('2027-03-03T02:00:00Z'),
    },
  },
  {
    name: 'a window that lasts a whole day when it closes as it opens',
    match: { from: '09:00', to: '09:00', quietMinutes: 720 },
    facts: {
      afterMs: Date.parse('2027-03-02T10:00:00Z'),
      lastMessageAtMs: Date.parse('2027-03-02T10:00:00Z'),
      zone: 'Europe/London',
    },
    expected: {
      atMs: Date.parse('2027-03-02T22:00:00Z'),
      closesAtMs: Date.parse('2027-03-03T09:00:00Z'),
    },
  },
  {
    name: "the window in the user's own zone",
    match: { from: '01:00', to: '05:00', quietMinutes: 30 },
    facts: {
      afterMs: Date.parse('2027-03-02T10:00:00Z'),
      lastMessageAtMs: Date.parse('2027-03-02T09:00:00Z'),
      zone: 'Australia/Sydney',
    },
    expected: {
      atMs: Date.parse('2027-03-02T14:00:00Z'),
      closesAtMs: Date.parse('2027-03-02T18:00:00Z'),
    },
  },
])('it gives $name', (row) => {
  expect(pickNextQuiet(row.match, row.facts)).toStrictEqual(row.expected);
});
