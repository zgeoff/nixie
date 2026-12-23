import type { Offer } from './collect-triggers.ts';

// The trigger's name as the feature that offers it knows it, without the feature's own.
export function toOfferedName(offer: Pick<Offer, 'on' | 'feature'>): string {
  return offer.on.slice(offer.feature.length + 1);
}
