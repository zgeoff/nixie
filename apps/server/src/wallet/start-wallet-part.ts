import { actionSettlers } from '@heynixie/actions';
import type { APIContext } from '@heynixie/api';
import type { ComputerTools } from '@heynixie/connectors/computer';
import { takeoverGuardedTools } from '@heynixie/connectors/computer';
import type { ActionConnector } from '@heynixie/connectors/connector';
import { featureBudgets } from '@heynixie/policy/budget';
import { freshTapChecks } from '@heynixie/proposals';
import { buildFrankfurterRates } from '@heynixie/rates-frankfurter';
import type { ToolDefinition } from '@heynixie/tools/definition';
import type { VaultService } from '@heynixie/vault';
import {
  buildPurchaseSettler,
  buildVaultCardHooks,
  buildWalletTools,
  createCardBudgets,
  createPayFreshTapCheck,
  walletToolNames,
} from '@heynixie/wallet';
import invariant from 'tiny-invariant';
import type { Cleanup } from '../types';

const payGuardedPrefixes = [walletToolNames.pay] as const;

export interface WalletPart {
  readonly tools: readonly ToolDefinition[];

  // runs the approved calls of wallet.pay
  readonly connector: ActionConnector | null;
}

const defaultRatesURL = 'https://api.frankfurter.dev/v1';

interface WalletPartInputs {
  readonly vault: Pick<
    VaultService,
    | 'bindCards'
    | 'readEntries'
    | 'readEntryFacts'
    | 'fillEntry'
    | 'guard'
    | 'holdTap'
    | 'writeFillFailure'
  >;
  readonly computer: ComputerTools;
  readonly cleanup: Pick<Cleanup, 'defer'>;

  // the fraction added to a purchase that a page prices outside dollars
  readonly conversionMargin: number;

  // the exchange-rate source's base URL; the spend display's when the deployment sets one
  readonly ratesURL: string | null;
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

  // a purchase that repeats takes a fresh tap, which this check holds for the action's attempt
  const freshTap = createPayFreshTapCheck(context);

  freshTapChecks.add('wallet', freshTap);

  // an attempt of wallet.pay that a crash cut short is settled by what it wrote before the click
  const settler = buildPurchaseSettler(context);

  actionSettlers.add('wallet', settler);

  // wallet.pay types a card into the desktop's browser, so it waits while a person holds the desktop
  takeoverGuardedTools.add('wallet', payGuardedPrefixes);

  // The lists outlive the server in their process, and the wallet reads through this server's
  // database, which closes at stop. A later server may have added its own, so keep that one.
  await inputs.cleanup.defer(() => {
    featureBudgets.remove('wallet', budgets.source);
    inputs.vault.bindCards(null);
    takeoverGuardedTools.remove('wallet', payGuardedPrefixes);
    freshTapChecks.remove('wallet', freshTap);
    actionSettlers.remove('wallet', settler);
  });

  return buildWalletTools({
    context,
    budgets: context.budgets,
    readEntries: () => inputs.vault.readEntries(),
    pay: {
      service: inputs.vault,
      computer: inputs.computer.toolOptions,
      rates: buildFrankfurterRates({
        apiURL: inputs.ratesURL ?? defaultRatesURL,
        fetch: globalThis.fetch,
      }),
      conversionMargin: inputs.conversionMargin,
    },
  });
}
