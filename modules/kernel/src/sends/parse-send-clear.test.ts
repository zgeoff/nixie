import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/events';
import { parseSendClear } from './parse-send-clear.ts';

test.each([
  [
    'kernel.send-queued',
    {
      actionID: 'action-1',
      operation: 'garden.order',
      askedAtMs: null,
      approvedAtMs: null,
      retry: { kind: 'never' },
      whenUnknown: 'ask',
    },
  ],
  [
    'kernel.send-queued',
    {
      actionID: 'action-1',
      operation: 'garden.order',
      askedAtMs: 4,
      approvedAtMs: 5,
      uses: [{ type: 'garden.bed', id: 'bed-1' }],
      retry: { kind: 'with-key', windowMs: 60_000 },
      whenUnknown: 'fail',
      broughtBy: 'garden',
    },
  ],
  ['kernel.send-restored', { takenAtMs: 5 }],
  ['kernel.send-held', { attempt: 1, isRefusal: false }],
  ['kernel.send-held', { attempt: 1, isRefusal: true, mayHaveChanged: true }],
  ['kernel.send-answered', { choice: 'approve', hasGiven: true }],
  ['kernel.send-answered', { choice: 'retry', hasGiven: false, givenAtMs: 5 }],
  ['kernel.send-attempt-started', { attempt: 1, key: 'key-1' }],
  ['kernel.send-retry-scheduled', { nextAtMs: 9, isRefusal: false }],
  ['kernel.send-unknown', { attempts: 1, streak: 1, probeAtMs: 9, reason: null }],
  ['kernel.send-unknown', { attempts: 3, streak: 3, probeAtMs: null, reason: 'unknown-streak' }],
  ['kernel.send-working', { attempt: 1, lookAtMs: 9 }],
  ['kernel.send-probed', { found: 'missing' }],
  [
    'kernel.send-outcome',
    { kind: 'done', by: null, confirmedBy: 'owner', foundDigest: 'digest-1' },
  ],
  [
    'kernel.send-outcome',
    { kind: 'failed', by: null, confirmedBy: null, mayHaveGone: true, tooLate: true },
  ],
  ['kernel.send-outcome', { kind: 'abandoned', by: 'forget', confirmedBy: null }],
] as const)('it reads the fields of %s %o', (kind, stored) => {
  const read: unknown = parseSendClear(kind, stored);

  expect(read).toStrictEqual(stored);
});

test('it drops a field it does not know, at every level', () => {
  const queued = {
    actionID: 'action-1',
    operation: 'garden.order',
    askedAtMs: null,
    approvedAtMs: null,
    whenUnknown: 'ask',
  } as const;

  const clear = parseSendClear('kernel.send-queued', {
    ...queued,
    uses: [{ type: 'garden.bed', id: 'bed-1', stale: true }],
    retry: { kind: 'never', stale: true },
    stale: true,
  });

  expect(clear).toStrictEqual({
    ...queued,
    uses: [{ type: 'garden.bed', id: 'bed-1' }],
    retry: { kind: 'never' },
  });
});

test.each([
  ['kernel.send-queued', { actionID: 'action-1' }, 'operation'],
  [
    'kernel.send-queued',
    {
      actionID: 'action-1',
      operation: 'garden.order',
      askedAtMs: null,
      approvedAtMs: null,
      retry: { kind: 'with-key' },
    },
    'retry.windowMs',
  ],
  [
    'kernel.send-queued',
    { actionID: 'action-1', operation: 'garden.order', askedAtMs: null, approvedAtMs: null },
    'retry',
  ],
  [
    'kernel.send-queued',
    {
      actionID: 'action-1',
      operation: 'garden.order',
      askedAtMs: null,
      approvedAtMs: null,
      retry: { kind: 'never' },
    },
    'whenUnknown',
  ],
  ['kernel.send-restored', {}, 'takenAtMs'],
  ['kernel.send-held', { attempt: 1 }, 'isRefusal'],
  ['kernel.send-answered', { choice: 'reject', hasGiven: false }, 'choice'],
  ['kernel.send-attempt-started', { attempt: 1 }, 'key'],
  ['kernel.send-retry-scheduled', { nextAtMs: 'soon', isRefusal: false }, 'nextAtMs'],
  ['kernel.send-unknown', { attempts: 1, streak: 1, probeAtMs: null, reason: 'whim' }, 'reason'],
  ['kernel.send-working', { attempt: 1 }, 'lookAtMs'],
  ['kernel.send-probed', { found: 'elsewhere' }, 'found'],
  ['kernel.send-outcome', { kind: 'done', by: null }, 'confirmedBy'],
] as const)('it refuses %s with %o, and names the field', (kind, stored, field) => {
  expect(() => parseSendClear(kind, stored)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
