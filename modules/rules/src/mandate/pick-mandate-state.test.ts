import { expect, test } from 'bun:test';
import type { ActionState } from '@heynixie/kernel';
import { pickMandateState } from './pick-mandate-state.ts';
import type { MandateFacts } from './pick-mandate-state.ts';
import type { MandateState } from './types.ts';

test.each<[string, Omit<MandateFacts, 'nowMs'>, MandateState | null]>([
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
    'a proposal a deny rule refused as no mandate',
    { state: 'denied', expiresAtMs: 2000, isInForce: false },
    null,
  ],
  [
    'a proposal its check refused as no mandate',
    { state: 'refused' satisfies ActionState, expiresAtMs: 2000, isInForce: false },
    null,
  ],
  [
    'a pending card whose input was erased as pending',
    { state: 'asked', expiresAtMs: null, isInForce: false },
    'pending',
  ],
])('#pickMandateState reads %s', (_case, facts, expected) => {
  expect(pickMandateState({ ...facts, nowMs: 1000 })).toBe(expected);
});
