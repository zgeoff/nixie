import { expect, test } from 'bun:test';
import { restoreCheckRecordSchema } from './restore-check-record';

test.each([
  ['a requested check', { state: 'requested', finishedAt: null, detail: null }],
  ['a passed check', { state: 'passed', finishedAt: 1_798_761_660_000, detail: null }],
  [
    'a failed check with its reason',
    { state: 'failed', finishedAt: 1_798_761_660_000, detail: 'a copy is missing' },
  ],
] as const)('it accepts %s', (_title, fields) => {
  const record = { format: 1, requestedAt: 1_798_761_600_000, ...fields } as const;

  expect(restoreCheckRecordSchema.safeParse(record).data).toStrictEqual(record);
});

test.each([
  [
    'a requested check with a finish time',
    { state: 'requested', finishedAt: 1_798_761_660_000, detail: null },
  ],
  ['a passed check with no finish time', { state: 'passed', finishedAt: null, detail: null }],
  [
    'a failed check with no reason',
    { state: 'failed', finishedAt: 1_798_761_660_000, detail: null },
  ],
  [
    'a passed check with a reason',
    { state: 'passed', finishedAt: 1_798_761_660_000, detail: 'a reason' },
  ],
])('it refuses %s', (_title, fields) => {
  const record = { format: 1, requestedAt: 1_798_761_600_000, ...fields };

  expect(restoreCheckRecordSchema.safeParse(record).success).toBeFalse();
});
