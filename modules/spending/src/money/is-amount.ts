import { MOST_DOLLARS } from '../constants.ts';

// Whether a number is an amount of dollars that nixie can count.
export function isAmount(dollars: number): boolean {
  return Number.isFinite(dollars) && dollars >= 0 && dollars <= MOST_DOLLARS;
}
