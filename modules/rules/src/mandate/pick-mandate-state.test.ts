import { expect, test } from 'bun:test';
import type { ActionState } from '@heynixie/kernel';
import { pickMandateState } from './pick-mandate-state.ts';
import type { MandateFacts } from './pick-mandate-state.ts';
import type { MandateState } from './types.ts';

test.each<[string, Omit<MandateFacts, 'nowMs' | 'hasAsked'>, MandateState]>([
  [
    'a card that waits as pending',
    { state: 'asked', expiresAtMs: 2000, isInForce: false },
    'pending',
  ],
  [
    'a card that waits past the end as lapsed',
    { state: 'asked', expiresAtMs: 500, isInForce: false },
    'lapsed',
  ],
  ['a mandate in force as active', { state: 'done', expiresAtMs: 2000, isInForce: true }, 'active'],
  [
    'a mandate past its end as expired',
    { state: 'done', expiresAtMs: 500, isInForce: true },
    'expired',
  ],
  [
    'a mandate whose rules you retired as ended',
    { state: 'done', expiresAtMs: 2000, isInForce: false },
    'ended',
  ],
  [
    'a mandate you turned down as rejected',
    { state: 'rejected', expiresAtMs: 2000, isInForce: false },
    'rejected',
  ],
  [
    'a card that expired as lapsed',
    { state: 'expired', expiresAtMs: 2000, isInForce: false },
    'lapsed',
  ],
  [
    'a card withdrawn as lapsed',
    { state: 'withdrawn', expiresAtMs: 2000, isInForce: false },
    'lapsed',
  ],
  [
    'a yes that its apply refused as lapsed',
    { state: 'refused', expiresAtMs: 2000, isInForce: false },
    'lapsed',
  ],
  [
    'a yes that a deny rule refused at commit as lapsed',
    { state: 'denied', expiresAtMs: 2000, isInForce: false },
    'lapsed',
  ],
  [
    'a yes whose write failed as lapsed',
    { state: 'failed', expiresAtMs: 2000, isInForce: false },
    'lapsed',
  ],
  [
    'a yes whose cause was stopped as lapsed',
    { state: 'revoked', expiresAtMs: 2000, isInForce: false },
    'lapsed',
  ],
  [
    'a pending card whose input was erased as pending',
    { state: 'asked', expiresAtMs: null, isInForce: false },
    'pending',
  ],
])('#pickMandateState reads %s, after a card', (_case, facts, expected) => {
  expect(pickMandateState({ ...facts, hasAsked: true, nowMs: 1000 })).toBe(expected);
});

test.each<[string, ActionState]>([
  ['a deny rule refused', 'denied'],
  ['its check refused', 'refused'],
  ['failed', 'failed'],
  ['was stopped with its cause', 'revoked'],
])('#pickMandateState reads a proposal that %s before any card as no mandate', (_case, state) => {
  expect(
    pickMandateState({ state, hasAsked: false, expiresAtMs: 2000, isInForce: false, nowMs: 1000 }),
  ).toBeNull();
});

test('#pickMandateState throws on a proposal that sends', () => {
  expect(() =>
    pickMandateState({
      state: 'sent',
      hasAsked: true,
      expiresAtMs: 2000,
      isInForce: false,
      nowMs: 1000,
    }),
  ).toThrow('A mandate proposal never sends');
});
