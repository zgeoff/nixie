import type { Deferred } from '../types.ts';

export function createDeferred<T>(): Deferred<T> & { readonly resolve: (value: T) => void } {
  let held: { readonly value: T } | null = null;

  return {
    get: () => {
      if (held === null) {
        throw new Error('a deferred port was read before bind');
      }

      return held.value;
    },
    resolve: (value) => {
      held = { value };
    },
  };
}
