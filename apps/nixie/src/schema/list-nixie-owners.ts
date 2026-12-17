import { listOwnerSchemas } from '@heynixie/kernel';
import type { OwnerSchema } from '@heynixie/storage';
import { buildNixieFeatures } from '../start/build-nixie-features.ts';

export function listNixieOwners(): readonly OwnerSchema[] {
  return listOwnerSchemas(buildNixieFeatures().features);
}
