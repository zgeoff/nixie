import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/events';
import { parseHoldClear } from './parse-hold-clear.ts';

test.each([
  ['kernel.held', { subject: { type: 'garden.bed', id: 'bed-1' }, reason: 'kernel.paused' }],
  ['kernel.released', { subject: { type: 'garden.bed', id: 'bed-1' }, reason: 'kernel.paused' }],
  ['kernel.let-through', { subject: { type: 'garden.bed', id: 'bed-1' } }],
  ['kernel.restored', { copyID: 'copy-1', takenAtMs: 5 }],
] as const)('it reads the fields of %s %o', (kind, stored) => {
  const read: unknown = parseHoldClear(kind, stored);

  expect(read).toStrictEqual(stored);
});

test('it drops a field it does not know', () => {
  const clear = parseHoldClear('kernel.restored', {
    copyID: 'copy-1',
    takenAtMs: 5,
    note: 'kept',
  });

  expect(clear).toStrictEqual({ copyID: 'copy-1', takenAtMs: 5 });
});

test.each([
  ['kernel.held', { subject: { type: 'garden.bed', id: 'bed-1' } }, 'reason'],
  ['kernel.released', { subject: { type: 'garden.bed' }, reason: 'kernel.paused' }, 'subject.id'],
  ['kernel.let-through', {}, 'subject'],
  ['kernel.restored', { takenAtMs: 5 }, 'copyID'],
] as const)('it refuses %s with %o, and names the field', (kind, stored, field) => {
  expect(() => parseHoldClear(kind, stored)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
