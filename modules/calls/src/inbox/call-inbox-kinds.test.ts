import { expect, test } from 'bun:test';
import { callInboxKinds } from './call-inbox-kinds';

test.each([
  { name: 'wakes its thread when its wake field is true', wake: { wake: true }, wakes: true },
  { name: 'wakes nothing when its wake field is false', wake: { wake: false }, wakes: false },
  { name: 'wakes its thread when it has no wake field', wake: {}, wakes: true },
])('it reads a call end that $name', (row) => {
  const ended = callInboxKinds.find((kind) => kind.kind === 'call.ended');
  const wakes = ended?.wakes({ callID: 'c7q2', endedBy: 'you', minutes: 2, ...row.wake });

  expect(wakes).toBe(row.wakes);
});

test.each([
  { kind: 'call.started', wakes: false },
  { kind: 'call.rang', wakes: false },
  { kind: 'call.answered', wakes: true },
])('it reads $kind as waking $wakes', (row) => {
  const found = callInboxKinds.find((kind) => kind.kind === row.kind);
  const wakes = found?.wakes({ callID: 'c7q2' });

  expect(wakes).toBe(row.wakes);
});
