import type { AnyScope, Scope, UseBinding } from '@heynixie/kernel';
import type { OfferOptions, TriggerMap } from '../types.ts';

// Marks a use that offers triggers. Only this package holds the symbol.
export const offerKey: unique symbol = Symbol('nixie.threads.offer');

export interface Offering<S extends Scope = AnyScope> {
  readonly [offerKey]: {
    readonly options: OfferOptions<S, TriggerMap>;
    readonly getBinding: () => UseBinding<S>;
  };
}

export function isOffering(use: object): use is Offering {
  return offerKey in use;
}
