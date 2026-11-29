import { expect, test } from 'bun:test';
import { restoreCheckOutcomeSchema } from './restore-check-outcome';
import { restoreCheckRequestSchema } from './restore-check-request';

test('it accepts a request that names its time', () => {
  const request = { format: 1, requestedAt: 1_798_761_660_000 } as const;

  expect(restoreCheckRequestSchema.safeParse(request).data).toStrictEqual(request);
});

test('it accepts a fetched outcome with no step', () => {
  const outcome = {
    format: 1,
    requestedAt: 1_798_761_600_000,
    writtenAt: 1_798_761_660_000,
    status: 'fetched',
    step: null,
  } as const;

  expect(restoreCheckOutcomeSchema.safeParse(outcome).data).toStrictEqual(outcome);
});

test('it accepts a failed outcome that names its step', () => {
  const outcome = {
    format: 1,
    requestedAt: 1_798_761_600_000,
    writtenAt: 1_798_761_660_000,
    status: 'failed',
    step: 'list',
  } as const;

  expect(restoreCheckOutcomeSchema.safeParse(outcome).data).toStrictEqual(outcome);
});

test.each([
  ['a failed outcome with no step', { status: 'failed', step: null }],
  ['a fetched outcome with a step', { status: 'fetched', step: 'list' }],
])('it refuses %s', (_title, fields) => {
  const outcome = {
    format: 1,
    requestedAt: 1_798_761_600_000,
    writtenAt: 1_798_761_660_000,
    ...fields,
  };

  expect(restoreCheckOutcomeSchema.safeParse(outcome).success).toBeFalse();
});
