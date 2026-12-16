import { actionSettlers } from '@heynixie/actions';
import type { APIContext } from '@heynixie/api';
import type { ComputerTools } from '@heynixie/connectors/computer';
import { takeoverGuardedTools } from '@heynixie/connectors/computer';
import type { ActionConnector } from '@heynixie/connectors/connector';
import { buildFrankfurterRates } from '@heynixie/rates-frankfurter';
import type { ToolDefinition } from '@heynixie/tools/definition';
import type { VaultService } from '@heynixie/vault';
import type { WalletProcedureInputs } from '@heynixie/wallet';
import { buildPurchaseSettler, buildWalletTools, walletToolNames } from '@heynixie/wallet';
import type { Cleanup } from '../types';

const payGuardedPrefixes = [walletToolNames.pay] as const;

export interface WalletPart {
  readonly tools: readonly ToolDefinition[];

  // runs the approved calls of wallet.pay
  readonly connector: ActionConnector | null;

  // what the wallet's procedures read: its own records and the vault's entries
  readonly procedures: WalletProcedureInputs;
}

const defaultRatesURL = 'https://api.frankfurter.dev/v1';

interface WalletPartInputs {
  readonly vault: Pick<
    VaultService,
    | 'bindCards'
    | 'readEntries'
    | 'readHeldKey'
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

  // the fetch that reads the exchange rates
  readonly fetch: typeof fetch;
}

// The wallet over the vault: it switches the vault's card entries on, and offers the tools that pay,
// and read and mark purchases. The part exists only while the config sets a `wallet` section.
export async function startWalletPart(
  inputs: WalletPartInputs,
  context: Pick<APIContext, 'log' | 'clock' | 'definitions'>,
): Promise<WalletPart> {
  inputs.vault.bindCards(true);

  // an attempt of wallet.pay that a crash cut short is settled by what it wrote before the click
  const settler = buildPurchaseSettler(context);

  actionSettlers.add('wallet', settler);

  // wallet.pay types a card into the desktop's browser, so it waits while a person holds the desktop
  takeoverGuardedTools.add('wallet', payGuardedPrefixes);

  // The lists outlive the server in their process, and the wallet reads through this server's
  // database, which closes at stop. A later server may have added its own, so keep that one.
  await inputs.cleanup.defer(() => {
    inputs.vault.bindCards(false);
    takeoverGuardedTools.remove('wallet', payGuardedPrefixes);
    actionSettlers.remove('wallet', settler);
  });

  const readEntries = () => inputs.vault.readEntries();

  const tools = buildWalletTools({
    context,
    readEntries,
    pay: {
      service: inputs.vault,
      computer: inputs.computer.toolOptions,
      rates: buildFrankfurterRates({
        apiURL: inputs.ratesURL ?? defaultRatesURL,
        fetch: inputs.fetch,
      }),
      conversionMargin: inputs.conversionMargin,
    },
  });

  return { ...tools, procedures: { context, readEntries } };
}
