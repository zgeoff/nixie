import { buildOwnedProjections } from '@heynixie/events';
import type { OwnedProjections } from '@heynixie/events';
import invariant from 'tiny-invariant';
import type { ActionsEnv } from '../act/types.ts';
import { KERNEL_OWNER, KERNEL_PROJECTIONS } from '../schema/kernel-owner.ts';
import type { Feature } from '../types.ts';

export function listOwnedProjections(
  features: readonly Feature[],
  owners: ActionsEnv['owners'],
): readonly OwnedProjections[] {
  return [
    buildOwnedProjections(KERNEL_OWNER, KERNEL_PROJECTIONS, { mustForget: true }),
    ...features.map((feature) => {
      const owner = owners.get(feature.name);

      invariant(owner !== undefined, () => `the feature ${feature.name} has no owner`);

      return buildOwnedProjections(owner, feature.projections);
    }),
  ];
}
