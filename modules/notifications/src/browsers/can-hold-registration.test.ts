import { expect, test } from 'bun:test';
import { canHoldRegistration } from './can-hold-registration.ts';

test.each([
  { kind: 'notifications.turned-on', clear: { sessionID: 'phone' } },
  { kind: 'kernel.action-started', clear: { operation: 'notifications.turn-on' } },
])('it says yes to $kind with $clear', (event) => {
  expect(canHoldRegistration(event)).toBe(true);
});

test.each([
  { kind: 'notifications.registered-again', clear: {} },
  { kind: 'kernel.action-started', clear: { operation: 'notifications.turn-off' } },
])('it says no to $kind with $clear', (event) => {
  expect(canHoldRegistration(event)).toBe(false);
});
