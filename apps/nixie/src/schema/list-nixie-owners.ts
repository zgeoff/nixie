import { listOwnerSchemas } from '@heynixie/kernel';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { sandboxes } from '@heynixie/sandboxes';
import type { OwnerSchema } from '@heynixie/storage';
import { buildNixieFeatures } from '../start/build-nixie-features.ts';
import { LISTED_ACTORS } from '../start/constants.ts';

// The listed plan never starts, so its runtime makes nothing.
const LISTED_RUNTIME: SandboxRuntime = {
  networks: ['none'],
  create: refuseListed,
  open: refuseListed,
  sleep: refuseListed,
  destroy: refuseListed,
  ping: refuseListed,
  takeImage: refuseListed,
};

// Each service's owner migrates before the features, as a start installs it. A start with a
// model also turns on the sandboxes service, so the list holds its owner too.
export function listNixieOwners(): readonly OwnerSchema[] {
  const built = buildNixieFeatures(LISTED_ACTORS);
  const coding = sandboxes.create({ runtime: LISTED_RUNTIME, onFailure: () => {} });

  const owners = [...built.services, coding].flatMap((service) =>
    service.owner === undefined ? [] : [service.owner],
  );

  return listOwnerSchemas([...owners, ...built.features]);
}

function refuseListed(): Promise<never> {
  return Promise.reject(new Error('a plan built only to be listed holds no sandbox'));
}
