import { listOwnerSchemas } from '@heynixie/kernel';
import type { OwnerSchema } from '@heynixie/storage';
import { buildNixieFeatures } from '../start/build-nixie-features.ts';

// The actors change no table, so the listing builds the features for these.
const LISTED_ACTORS = {
  owner: { id: 'owner', label: 'you' },
  assistant: { id: 'assistant', label: 'the assistant' },
  host: { id: 'host', label: 'the host' },
  'sign-in': { id: 'sign-in', label: 'sign-in' },
};

// Each service's owner migrates before the features, as a start installs it.
export function listNixieOwners(): readonly OwnerSchema[] {
  const built = buildNixieFeatures(LISTED_ACTORS);

  const owners = built.services.flatMap((service) =>
    service.owner === undefined ? [] : [service.owner],
  );

  return listOwnerSchemas([...owners, ...built.features]);
}
