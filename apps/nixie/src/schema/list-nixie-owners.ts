import { listOwnerSchemas } from '@heynixie/kernel';
import type { OwnerSchema } from '@heynixie/storage';
import { timers } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { buildNixieFeatures } from '../start/build-nixie-features.ts';

// Each service's owner migrates before the features, as a start installs it.
export function listNixieOwners(): readonly OwnerSchema[] {
  const timerOwner = timers.create().owner;

  invariant(timerOwner !== undefined, 'the timers service owns its tables');

  return listOwnerSchemas([timerOwner, ...buildNixieFeatures().features]);
}
