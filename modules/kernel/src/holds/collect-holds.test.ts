import { expect, test } from 'bun:test';
import { collectHolds } from './collect-holds.ts';

test.each([
  {
    name: 'a hold on its own subject',
    subject: 'bed',
    letThrough: 'none',
    expected: 'kernel.paused,garden.frost',
  },
  { name: 'another subject', subject: 'pond', letThrough: 'none', expected: 'kernel.paused' },
  { name: 'a subject let through', subject: 'pond', letThrough: 'pond', expected: '' },
  {
    name: 'a hold of its own that was let through',
    subject: 'bed',
    letThrough: 'bed',
    expected: 'garden.frost',
  },
])('it gives the holds on work with $name', (row) => {
  const holds = collectHolds(
    {
      holds: [
        {
          subject: { type: 'kernel.everything', id: 'everything' },
          reason: 'kernel.paused',
          sinceMs: 1,
        },
        { subject: { type: 'garden.place', id: 'bed' }, reason: 'garden.frost', sinceMs: 2 },
      ],
      letThrough: [{ type: 'garden.place', id: row.letThrough }],
    },
    [{ type: 'garden.place', id: row.subject }],
  );

  expect(holds.map((hold) => hold.reason).join(',')).toBe(row.expected);
});

test.each([
  { reason: 'kernel.restored', expected: 'kernel.restored' },
  { reason: 'kernel.drained', expected: 'kernel.drained' },
])('it keeps let-through work held by a hold on all of nixie for $reason beside a pause', (row) => {
  const holds = collectHolds(
    {
      holds: [
        {
          subject: { type: 'kernel.everything', id: 'everything' },
          reason: 'kernel.paused',
          sinceMs: 1,
        },
        {
          subject: { type: 'kernel.everything', id: 'everything' },
          reason: row.reason,
          sinceMs: 2,
        },
      ],
      letThrough: [{ type: 'garden.place', id: 'pond' }],
    },
    [{ type: 'garden.place', id: 'pond' }],
  );

  expect(holds.map((hold) => hold.reason).join(',')).toBe(row.expected);
});
