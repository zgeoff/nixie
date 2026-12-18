import { listOwnerSchemas } from '@heynixie/kernel';
import type { OwnerSchema } from '@heynixie/storage';
import { buildNixieFeatures } from '../start/build-nixie-features.ts';

export function listNixieOwners(): readonly OwnerSchema[] {
  const built = buildNixieFeatures();

  return listOwnerSchemas([...built.owners, ...built.features]);
}
