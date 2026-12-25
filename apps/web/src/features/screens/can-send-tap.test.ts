import { expect, test } from 'bun:test';
import { canSendTap } from './can-send-tap.ts';

test('it admits the first tap of a region', () => {
  expect(canSendTap([], 1_000_000)).toBeTrue();
});

test('it refuses a second tap inside a second', () => {
  expect(canSendTap([1_000_000], 1_000_999)).toBeFalse();
});

test('it admits a tap a second after the last', () => {
  expect(canSendTap([1_000_000], 1_001_000)).toBeTrue();
});

test('it refuses the 31st tap of a minute', () => {
  const sent = Array.from({ length: 30 }, (_, index) => 1_000_000 + index * 1500);

  expect(canSendTap(sent, 1_000_000 + 30 * 1500)).toBeFalse();
});

test('it admits a tap once the minute has passed', () => {
  const sent = Array.from({ length: 30 }, (_, index) => 1_000_000 + index * 1500);

  expect(canSendTap(sent, 1_000_000 + 60_000 + 1)).toBeTrue();
});
