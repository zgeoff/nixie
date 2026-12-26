import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/events';
import { parseNoticeClear } from './parse-notice-clear.ts';

test.each([
  ['kernel.notice-queued', { actionID: 'action-1' }],
  ['kernel.notice-queued', { actionID: 'action-1', dueAtMs: 9 }],
  ['kernel.notice-waiting', { attempts: 1, nextAttemptAtMs: 9 }],
  ['kernel.notice-delivered', { attempts: 1 }],
  ['kernel.notice-dropped', { reason: 'the action is gone' }],
] as const)('it reads the fields of %s %o', (kind, stored) => {
  const read: unknown = parseNoticeClear(kind, stored);

  expect(read).toStrictEqual(stored);
});

test('it drops a field it does not know', () => {
  const clear = parseNoticeClear('kernel.notice-delivered', { attempts: 1, stale: true });

  expect(clear).toStrictEqual({ attempts: 1 });
});

test.each([
  ['kernel.notice-queued', { dueAtMs: 9 }, 'actionID'],
  ['kernel.notice-waiting', { attempts: 1 }, 'nextAttemptAtMs'],
  ['kernel.notice-delivered', { attempts: 'one' }, 'attempts'],
  ['kernel.notice-dropped', { reason: 'the shed is full' }, 'reason'],
] as const)('it refuses %s with %o, and names the field', (kind, stored, field) => {
  expect(() => parseNoticeClear(kind, stored)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
