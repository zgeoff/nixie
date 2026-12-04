import type { APIContext } from '@heynixie/api';
import { createShortID } from '@heynixie/db/database';
import type { ModelCredentials } from '@heynixie/models';
import type { VaultService } from '@heynixie/vault';
import { createVaultService, toVaultSettings } from '@heynixie/vault';
import invariant from 'tiny-invariant';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import type { VaultSlot } from './create-vault-slot';

export interface VaultPart {
  readonly service: VaultService;
}

interface VaultPartInputs {
  readonly config: Pick<DeploymentConfig, 'vault'>;
  readonly credentials: ModelCredentials;
  readonly vaultSlot: VaultSlot;
  readonly bindingKey: CryptoKey;
}

// The vault over the log, with its backend bound into the credential store, after it removes the
// keys that a write which stopped left behind. The part exists only while the config sets a `vault`
// section.
export async function startVaultPart(
  inputs: VaultPartInputs,
  context: Pick<APIContext, 'log' | 'clock' | 'definitions'>,
): Promise<VaultPart> {
  invariant(inputs.config.vault, 'the vault part starts only with a vault section');

  const service = createVaultService(
    {
      log: context.log,
      clock: context.clock,
      definitions: context.definitions,
      settings: toVaultSettings(inputs.config.vault),
      bindingKey: inputs.bindingKey,
      createShortID,
    },
    inputs.credentials.store,
  );

  await service.sweepKeys();

  inputs.vaultSlot.bind(() => service.backend);

  return { service };
}
