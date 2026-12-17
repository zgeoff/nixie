import { expect, test } from 'bun:test';
import { pickProbeStep } from './pick-probe-step.ts';

test('it settles a send as done when the probe finds it landed', () => {
  expect(
    pickProbeStep(
      { kind: 'landed', sent: null },
      { retry: { kind: 'never' }, attempts: 1, nowMs: 5000 },
    ),
  ).toStrictEqual({ kind: 'done', sent: null });
});

test('it attempts again when the probe finds the send missing', () => {
  expect(
    pickProbeStep({ kind: 'missing' }, { retry: { kind: 'never' }, attempts: 1, nowMs: 5000 }),
  ).toStrictEqual({
    kind: 'retry',
    atMs: 5000,
  });
});

test('it brings a missing send to the owner once the schedule has no attempt left', () => {
  expect(
    pickProbeStep({ kind: 'missing' }, { retry: { kind: 'never' }, attempts: 5, nowMs: 5000 }),
  ).toStrictEqual({
    kind: 'ask',
    reason: 'retries-exhausted',
  });
});

test('it brings a send to the owner when the probe cannot tell', () => {
  expect(
    pickProbeStep(
      { kind: 'unknown' },
      { retry: { kind: 'with-key', windowMs: 60_000 }, attempts: 1, nowMs: 5000 },
    ),
  ).toStrictEqual({ kind: 'ask', reason: 'probe-unknown' });
});

test('it retries a repeatable send after the schedule delay when the probe cannot tell', () => {
  expect(
    pickProbeStep({ kind: 'unknown' }, { retry: { kind: 'repeatable' }, attempts: 1, nowMs: 5000 }),
  ).toStrictEqual({ kind: 'retry', atMs: 35_000 });
});

test('it brings a repeatable send the probe cannot place to the owner once the schedule has no attempt left', () => {
  expect(
    pickProbeStep({ kind: 'unknown' }, { retry: { kind: 'repeatable' }, attempts: 5, nowMs: 5000 }),
  ).toStrictEqual({ kind: 'ask', reason: 'retries-exhausted' });
});
