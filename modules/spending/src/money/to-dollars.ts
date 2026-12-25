import { MICROS_IN_DOLLAR } from '../constants.ts';

export function toDollars(micros: number): number {
  return micros / MICROS_IN_DOLLAR;
}
