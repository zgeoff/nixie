import type { APIContext } from '@heynixie/api';
import type { ComputerTools } from '@heynixie/connectors/computer';
import { createShortID } from '@heynixie/db/database';
import type { ModelCredentials } from '@heynixie/models';
import type { AccountTools, VaultService } from '@heynixie/vault';
import { buildAccountTools, createVaultService, toVaultSettings } from '@heynixie/vault';
import invariant from 'tiny-invariant';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import type { VaultSlot } from './create-vault-slot';

export interface VaultPart {
  readonly service: VaultService;

  // the account tools and the connector that runs their approved calls
  readonly accounts: AccountTools;
}

interface VaultPartInputs {
  readonly config: Pick<DeploymentConfig, 'vault' | 'owner' | 'mail'>;
  readonly credentials: ModelCredentials;
  readonly vaultSlot: VaultSlot;
  readonly bindingKey: CryptoKey;

  // the computer that the account tools drive, which a vault section needs the config to hold
  readonly computer: ComputerTools;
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
  inputs.vaultSlot.bindGuard(service.guard);

  return {
    service,
    accounts: buildAccountTools({
      service,
      computer: inputs.computer.toolOptions,
      ownerName: inputs.config.owner.name,
      isMailOn: inputs.config.mail !== undefined,
    }),
  };
}
