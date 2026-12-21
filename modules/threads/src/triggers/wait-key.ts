import type { AnyScope, Scope, UseBinding } from '@heynixie/kernel';
import type { WaitUseOptions } from '../types.ts';

// Marks a use that waits for triggers. Only this package holds the symbol.
export const waitKey: unique symbol = Symbol('nixie.threads.wait');

export interface Waiting<S extends Scope = AnyScope> {
  readonly [waitKey]: {
    readonly options: WaitUseOptions<S>;
    readonly getBinding: () => UseBinding<S>;
  };
}

export function isWaiting(use: object): use is Waiting {
  return waitKey in use;
}
