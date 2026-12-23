import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/events';
import { parseSendPayload } from './parse-send-payload.ts';

test.each([
  ['kernel.send-queued', { intent: { bed: 'north' } }],
  ['kernel.send-answered', { given: { code: 'heron' } }],
  ['kernel.send-outcome', { sent: { orderID: 'order-1' } }],
  ['kernel.send-outcome', { reason: 'the shop is shut' }],
  ['kernel.send-outcome', {}],
] as const)('it reads the fields of %s %o', (kind, stored) => {
  const read: unknown = parseSendPayload(kind, stored);

  expect(read).toStrictEqual(stored);
});

test('it drops a field it does not know, and keeps the whole intent', () => {
  const payload = parseSendPayload('kernel.send-queued', { intent: { bed: 'north' }, stale: true });

  expect(payload).toStrictEqual({ intent: { bed: 'north' } });
});

test.each([
  ['kernel.send-queued', {}, 'intent'],
  ['kernel.send-answered', { given: 'heron' }, 'given'],
  ['kernel.send-outcome', { reason: 42 }, 'reason'],
] as const)('it refuses %s with %o, and names the field', (kind, stored, field) => {
  expect(() => parseSendPayload(kind, stored)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
