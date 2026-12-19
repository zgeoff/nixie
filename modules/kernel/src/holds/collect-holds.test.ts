import { expect, test } from 'bun:test';
import { collectHolds } from './collect-holds.ts';

test.each([
  {
    name: 'a hold on its own subject',
    subject: 'bed',
    letThrough: 'none',
    expected: 'paused,frost',
  },
  { name: 'another subject', subject: 'pond', letThrough: 'none', expected: 'paused' },
  { name: 'a subject let through', subject: 'pond', letThrough: 'pond', expected: '' },
  {
    name: 'a hold of its own that was let through',
    subject: 'bed',
    letThrough: 'bed',
    expected: 'frost',
  },
])('it gives the holds on work with $name', (row) => {
  const holds = collectHolds(
    {
      holds: [
        { subject: { type: 'kernel.everything', id: 'everything' }, reason: 'paused', sinceMs: 1 },
        { subject: { type: 'garden.place', id: 'bed' }, reason: 'frost', sinceMs: 2 },
      ],
      letThrough: [{ type: 'garden.place', id: row.letThrough }],
    },
    [{ type: 'garden.place', id: row.subject }],
  );

  expect(holds.map((hold) => hold.reason).join(',')).toBe(row.expected);
});
