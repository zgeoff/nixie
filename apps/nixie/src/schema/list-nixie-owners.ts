import { listOwnerSchemas } from '@heynixie/kernel';
import type { OwnerSchema } from '@heynixie/storage';
import { buildNixieFeatures } from '../start/build-nixie-features.ts';
import { buildNixieServices } from '../start/build-nixie-services.ts';

// Each service's owner migrates before the features, as a start installs it. The zone changes no
// table.
export function listNixieOwners(): readonly OwnerSchema[] {
  const owners = buildNixieServices('UTC').flatMap((service) =>
    service.owner === undefined ? [] : [service.owner],
  );

  return listOwnerSchemas([...owners, ...buildNixieFeatures().features]);
}
