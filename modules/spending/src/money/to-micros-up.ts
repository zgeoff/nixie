import invariant from 'tiny-invariant';
import { MICROS_IN_DOLLAR, MOST_DOLLARS } from '../constants.ts';

// Dollars as whole millionths, rounded up, so no cost ever counts as nothing. The rounding to 3
// decimals first drops float noise, so 0.41 dollars is 410000 and not 410001.
export function toMicrosUp(dollars: number): number {
  invariant(
    Number.isFinite(dollars) && dollars >= 0 && dollars <= MOST_DOLLARS,
    'an amount of money is a number of dollars from 0 up',
  );

  const micros = Math.ceil(Number((dollars * MICROS_IN_DOLLAR).toFixed(3)));

  return dollars > 0 ? Math.max(1, micros) : 0;
}
