import type { APIContext } from '@heynixie/api';
import { takeoverGuardedTools } from '@heynixie/connectors/computer';
import { featureBudgets } from '@heynixie/policy/budget';
import type { ToolDefinition } from '@heynixie/tools/definition';
import type { VaultService } from '@heynixie/vault';
import {
  buildVaultCardHooks,
  buildWalletTools,
  createCardBudgets,
  walletToolNames,
} from '@heynixie/wallet';
import invariant from 'tiny-invariant';
import type { Cleanup } from '../types';

const payGuardedPrefixes = [walletToolNames.pay] as const;

export interface WalletPart {
  readonly tools: readonly ToolDefinition[];
}

interface WalletPartInputs {
  readonly vault: Pick<VaultService, 'bindCards' | 'readEntries'>;
  readonly cleanup: Pick<Cleanup, 'defer'>;
}

// The wallet over the vault: it gives the vault what a card entry needs, lists each card's budget
// for the rule parser and the ledger, and offers the tools that read and mark purchases. The part
// exists only while the config sets a `wallet` section.
export async function startWalletPart(
  inputs: WalletPartInputs,
  context: Pick<APIContext, 'log' | 'clock' | 'definitions' | 'budgets'>,
): Promise<WalletPart> {
  invariant(context.budgets, 'the wallet needs the budgets of the server');

  const budgets = createCardBudgets(context.log.writer.db);

  await budgets.refresh();

  featureBudgets.add('wallet', budgets.source);
  inputs.vault.bindCards(buildVaultCardHooks(context, budgets.refresh));

  // wallet.pay types a card into the desktop's browser, so it waits while a person holds the desktop
  takeoverGuardedTools.add('wallet', payGuardedPrefixes);

  // The lists outlive the server in their process, and the wallet reads through this server's
  // database, which closes at stop. A later server may have added its own, so keep that one.
  await inputs.cleanup.defer(() => {
    featureBudgets.remove('wallet', budgets.source);
    inputs.vault.bindCards(null);
    takeoverGuardedTools.remove('wallet', payGuardedPrefixes);
  });

  return {
    tools: buildWalletTools({
      context,
      budgets: context.budgets,
      readEntries: () => inputs.vault.readEntries(),
    }),
  };
}
