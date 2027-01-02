import type { Feature, Service } from '@heynixie/kernel';
import { buildSmall } from './build-small.ts';
import type { SmallOptions } from './build-small.ts';
import { ROLES } from './constants.ts';
import { listSmallSurfaces } from './surfaces/list-small-surfaces.ts';

// Before the store opens there are no actor IDs. This plan lists the schemas and never starts.
export function listSmallFeatures(
  parts: Omit<SmallOptions, 'checks' | 'mountedSecrets' | 'openKeywordIndex'>,
): readonly Feature[] {
  const actors = {
    owner: { id: 'owner', label: ROLES.owner },
    assistant: { id: 'assistant', label: ROLES.assistant },
    host: { id: 'host', label: ROLES.host },
    'sign-in': { id: 'sign-in', label: ROLES['sign-in'] },
  };

  const plan = buildSmall(
    actors,
    {
      ...parts,
      checks: [],
      mountedSecrets: new Set(),
      openKeywordIndex: () => {
        throw new Error('a plan that lists the schemas never starts');
      },
    },
    listSmallSurfaces,
  ).plan;

  const services: readonly Service[] = plan.services ?? [];

  const owners = services.flatMap((service) =>
    service.owner === undefined ? [] : [service.owner],
  );

  return [...owners, ...plan.features];
}
