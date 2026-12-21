import type { Scope, UseBinding } from '@heynixie/kernel';
import type { RunnerOptions } from '../types.ts';

// Marks a use that runs threads. Only this package holds the symbol.
export const runnerKey: unique symbol = Symbol('nixie.threads.runner');

export interface Runnable<S extends Scope> {
  readonly [runnerKey]: {
    readonly options: RunnerOptions<S>;
    readonly getBinding: () => UseBinding<S>;
  };
}

export function isRunnable(use: object): use is Runnable<Scope> {
  return runnerKey in use;
}
