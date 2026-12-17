import { EVENTS_OWNER } from '@heynixie/events';
import { buildOwner } from '@heynixie/storage';
import type { Owner, OwnerSchema } from '@heynixie/storage';
import { kitKey } from '../feature-kit/kit-key.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import type { AnyFeature, AnyScope } from '../types.ts';

// Every owner a start migrates, in the order it migrates them: the event log, the kernel, then each
// feature in the order the plan lists it.
export function listOwnerSchemas(features: readonly AnyFeature[]): readonly OwnerSchema[] {
  return [EVENTS_OWNER, KERNEL_OWNER, ...buildFeatureOwners(features).values()];
}

export function buildFeatureOwners(
  features: readonly AnyFeature[],
): ReadonlyMap<string, Owner<AnyScope['tables']>> {
  return new Map(
    features.map((feature) => [
      feature.name,
      buildOwner<AnyScope['tables']>(feature.name, feature[kitKey].migrations),
    ]),
  );
}
