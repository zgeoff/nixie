import type { ChosenModel } from '@heynixie/agent';
import type { MountedSecret, SecretsService } from '@heynixie/secrets';

// How a model request goes out: on the network of that one request, with the deployment's key sealed
// on it. The vault opens the key only for the key's own sites, and cuts it out of the reply.
export function makeModelSend(
  vault: Pick<SecretsService, 'sealMounted'>,
  key: MountedSecret | undefined,
): ChosenModel<unknown>['send'] {
  const sealed = key === undefined ? {} : { secret: vault.sealMounted(key) };

  return (network, url, init) => network.fetch(url, { ...init, ...sealed });
}
