import { listOwnerSchemas } from '@heynixie/kernel';
import type { OwnerSchema } from '@heynixie/storage';
import { buildNixieFeatures } from '../start/build-nixie-features.ts';
import { LISTED_ACTORS } from '../start/constants.ts';

// Each service's owner migrates before the features, as a start installs it.
export function listNixieOwners(): readonly OwnerSchema[] {
  const built = buildNixieFeatures(LISTED_ACTORS);

  const owners = built.services.flatMap((service) =>
    service.owner === undefined ? [] : [service.owner],
  );

  return listOwnerSchemas([...owners, ...built.features]);
}
