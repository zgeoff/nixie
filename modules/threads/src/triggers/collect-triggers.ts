import type { InstalledUse } from '@heynixie/kernel';
import { attachKey, pickAttachable } from '../service/attach-key.ts';
import type { AnyMessageType, AnyTrigger } from '../types.ts';
import { isOffering, offerKey } from './offer-key.ts';
import type { Offering } from './offer-key.ts';

export interface Offer {
  // <feature>.<name>, as the capabilities table and a wait name it.
  readonly on: string;
  readonly feature: string;
  readonly trigger: AnyTrigger;

  // The stored name of the type of message a firing delivers, or null when the feature declares
  // none, which the service's check refuses.
  readonly type: string | null;
  readonly offering: Offering[typeof offerKey];
}

export interface KnownTriggers {
  readonly offers: ReadonlyMap<string, Offer>;
}

// Every trigger the installed features offer.
export function collectTriggers(uses: readonly InstalledUse[]): KnownTriggers {
  const offers = new Map<string, Offer>();

  for (const installed of uses) {
    const use: object = installed.use;
    const feature = installed.feature;

    if (!isOffering(use)) {
      continue;
    }

    const offering = use[offerKey];

    for (const [name, trigger] of Object.entries(offering.options.offers)) {
      offers.set(`${feature}.${name}`, {
        on: `${feature}.${name}`,
        feature,
        trigger,
        type: findTypeName(uses, feature, trigger.message),
        offering,
      });
    }
  }

  return { offers };
}

// The name a feature's own messages use declares the type under, as threads stores it.
function findTypeName(
  uses: readonly InstalledUse[],
  feature: string,
  type: AnyMessageType,
): string | null {
  for (const installed of uses.filter((one) => one.feature === feature)) {
    for (const [name, declared] of Object.entries(pickAttachable(installed)[attachKey].types)) {
      if (declared === type) {
        return `${feature}.${name}`;
      }
    }
  }

  return null;
}
