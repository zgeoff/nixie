import type { AnyScope, Scope, UseBinding } from '@heynixie/kernel';
import type { AnyTrigger, TriggersOptions, WaitsOptions } from './types.ts';

// Join the two uses to the running service. Only this package holds them.
export const offersKey: unique symbol = Symbol('nixie.threads.offers');
export const waitsKey: unique symbol = Symbol('nixie.threads.waits');

export interface Offering<S extends Scope = AnyScope> {
  readonly [offersKey]: {
    readonly options: TriggersOptions<S, Readonly<Record<string, AnyTrigger>>>;
    readonly readBinding: () => UseBinding<S>;
  };
}

export interface Waiting<S extends Scope = AnyScope> {
  readonly [waitsKey]: {
    readonly options: WaitsOptions<S>;
    readonly readBinding: () => UseBinding<S>;
  };
}

export function isOffering(use: object): use is Offering {
  return offersKey in use;
}

export function isWaiting(use: object): use is Waiting {
  return waitsKey in use;
}
