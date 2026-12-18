import { listOwnerSchemas } from '@heynixie/kernel';
import type { OwnerSchema } from '@heynixie/storage';
import { buildIdleNixie } from '../start/build-idle-nixie.ts';

export function listNixieOwners(): readonly OwnerSchema[] {
  const built = buildIdleNixie();

  return listOwnerSchemas([
    ...built.services.flatMap((service) => service.owner ?? []),
    ...built.features,
  ]);
}
