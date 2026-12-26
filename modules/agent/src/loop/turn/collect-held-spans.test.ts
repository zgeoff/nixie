import { expect, test } from 'bun:test';
import { collectHeldSpans } from './collect-held-spans.ts';
import type { HeldFacts } from './collect-held-spans.ts';

test.each<{ name: string; facts: HeldFacts; expected: { fromMs: number; toMs: number }[] }>([
  {
    name: 'nothing when nothing was held',
    facts: { holds: [], outage: null },
    expected: [],
  },
  {
    name: 'a pause of all of nixie',
    facts: {
      holds: [
        {
          subject: { type: 'garden.season', id: 'spring' },
          scope: 'all',
          sinceMs: 10,
          untilMs: 20,
        },
      ],
      outage: null,
    },
    expected: [{ fromMs: 10, toMs: 20 }],
  },
  {
    name: 'an outage that a pause touches as one span',
    facts: {
      holds: [
        {
          subject: { type: 'garden.season', id: 'spring' },
          scope: 'cause',
          sinceMs: 20,
          untilMs: 25,
        },
      ],
      outage: { fromMs: 5, toMs: 20 },
    },
    expected: [{ fromMs: 5, toMs: 25 }],
  },
  {
    name: 'a hold inside a longer one as the longer one',
    facts: {
      holds: [
        {
          subject: { type: 'garden.season', id: 'spring' },
          scope: 'cause',
          sinceMs: 12,
          untilMs: 15,
        },
        {
          subject: { type: 'garden.season', id: 'spring' },
          scope: 'all',
          sinceMs: 10,
          untilMs: 30,
        },
      ],
      outage: null,
    },
    expected: [{ fromMs: 10, toMs: 30 }],
  },
  {
    name: 'two holds with time between them apart',
    facts: {
      holds: [
        {
          subject: { type: 'garden.season', id: 'spring' },
          scope: 'cause',
          sinceMs: 40,
          untilMs: 50,
        },
        {
          subject: { type: 'garden.season', id: 'spring' },
          scope: 'cause',
          sinceMs: 10,
          untilMs: 20,
        },
      ],
      outage: null,
    },
    expected: [
      { fromMs: 10, toMs: 20 },
      { fromMs: 40, toMs: 50 },
    ],
  },
])('it gives $name', (row) => {
  expect(collectHeldSpans(row.facts)).toStrictEqual(row.expected);
});
