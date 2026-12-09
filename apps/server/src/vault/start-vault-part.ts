import type { APIContext } from '@heynixie/api';
import type { ComputerTools } from '@heynixie/connectors/computer';
import {
  makeActionScans,
  sortCallResult,
  takeoverGuardedTools,
} from '@heynixie/connectors/computer';
import { createShortID } from '@heynixie/db/database';
import type { ModelCredentials } from '@heynixie/models';
import { freshTapChecks } from '@heynixie/proposals';
import type { AccountTools, VaultService } from '@heynixie/vault';
import { buildAccountTools, createVaultService, toVaultSettings } from '@heynixie/vault';
import invariant from 'tiny-invariant';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import type { Cleanup } from '../types';
import type { VaultSlot } from './create-vault-slot';

const clearSiteTimeoutMs = 30_000;
const accountGuardedPrefixes = ['account.'] as const;

export interface VaultPart {
  readonly service: VaultService;

  // the account tools and the connector that runs their approved calls
  readonly accounts: AccountTools;
}

interface VaultPartInputs {
  readonly config: Pick<DeploymentConfig, 'vault' | 'owner' | 'mail' | 'web_fetch'>;
  readonly credentials: ModelCredentials;
  readonly vaultSlot: VaultSlot;
  readonly bindingKey: CryptoKey;

  // the computer that the account tools drive, which a vault section needs the config to hold
  readonly computer: ComputerTools;

  readonly cleanup: Pick<Cleanup, 'defer'>;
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
      settings: toVaultSettings(
        inputs.config.vault,
        inputs.config.web_fetch.secretOwnValueMinChars,
      ),
      bindingKey: inputs.bindingKey,
      createShortID,
    },
    inputs.credentials.store,
  );

  await service.sweepKeys();

  inputs.vaultSlot.bind(() => service.backend);

  service.bindSiteClear(async (origins) => {
    const called = await inputs.computer.toolOptions.computer.call({
      timeoutMs: clearSiteTimeoutMs,
      ...makeActionScans(inputs.computer.toolOptions),
      request: { op: 'clearSite', origins: [...origins] },
    });

    const sorted = sortCallResult(called);

    if (sorted.kind === 'refused' || sorted.reply.kind !== 'cleared') {
      throw new Error('the browser did not clear the site, so the forget stays open for a retry');
    }
  });

  inputs.vaultSlot.bindGuard(service.guard);

  // a call that reads a locked secret waits for a fresh tap, which this check opens
  freshTapChecks.add('vault', service.freshTap);

  // the account tools act on the desktop, so they wait while a person holds it
  takeoverGuardedTools.add('vault', accountGuardedPrefixes);

  // The list outlives the server in its process, and the check reads through this server's
  // database, which closes at stop. A later server may have added its own check, so keep that one.
  await inputs.cleanup.defer(() => {
    freshTapChecks.remove('vault', service.freshTap);
    takeoverGuardedTools.remove('vault', accountGuardedPrefixes);
  });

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
