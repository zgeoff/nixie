import invariant from 'tiny-invariant';
import { createSlot } from './create-slot';
import type { Contribution } from './create-slot';

export function createService<Value extends object>(name: string) {
  const slot = createSlot<Value>(name, true);

  return {
    ...slot,
    get: (contributions: readonly Contribution[]) => {
      const [value] = slot.collect(contributions);

      invariant(value, `missing service ${name}`);

      return value;
    },
  };
}
