import { expect, test } from 'bun:test';
import { toMicrosUp } from './to-micros-up.ts';

test.each([
  [0.41, 410_000],
  [0, 0],
  [1.2345678, 1_234_568],
  [0.0000001, 1],
  [1e-12, 1],
  [12.4, 12_400_000],
])('it rounds %p dollars up to %p millionths', (dollars, micros) => {
  expect(toMicrosUp(dollars)).toBe(micros);
});

test.each([[Number.NaN], [Number.POSITIVE_INFINITY], [-0.01], [1e12]])(
  'it throws for %p, which is no amount of money',
  (dollars) => {
    expect(() => toMicrosUp(dollars)).toThrow();
  },
);
