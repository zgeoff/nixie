import { actionSettlers } from '@heynixie/actions';
import type { APIContext } from '@heynixie/api';
import type { ComputerTools } from '@heynixie/connectors/computer';
import { takeoverGuardedTools } from '@heynixie/connectors/computer';
import type { ActionConnector } from '@heynixie/connectors/connector';
import { buildFrankfurterRates } from '@heynixie/rates-frankfurter';
import type { ToolDefinition } from '@heynixie/tools/definition';
import type { PaymentCards, WalletProcedureInputs } from '@heynixie/wallet';
import { buildPurchaseSettler, buildWalletTools, walletToolNames } from '@heynixie/wallet';
import type { Cleanup } from '../types';

const payGuardedPrefixes = [walletToolNames.pay] as const;

export interface WalletPart {
  readonly tools: readonly ToolDefinition[];

  // runs the approved calls of wallet.pay
  readonly connector: ActionConnector | null;

  readonly procedures: WalletProcedureInputs;
}

const defaultRatesURL = 'https://api.frankfurter.dev/v1';

interface WalletPartInputs {
  readonly cards: PaymentCards;
  readonly computer: ComputerTools;
  readonly cleanup: Pick<Cleanup, 'defer'>;

  // the fraction added to a purchase that a page prices outside dollars
  readonly conversionMargin: number;

  // the exchange-rate source's base URL; the spend display's when the deployment sets one
  readonly ratesURL: string | null;
}

export async function startWalletPart(
  inputs: WalletPartInputs,
  context: Pick<APIContext, 'log' | 'clock' | 'definitions'>,
): Promise<WalletPart> {
  inputs.cards.bindCards(true);

  // an attempt of wallet.pay that a crash cut short is settled by what it wrote before the click
  const settler = buildPurchaseSettler(context);

  actionSettlers.add('wallet', settler);

  // wallet.pay types a card into the desktop's browser, so it waits while a person holds the desktop
  takeoverGuardedTools.add('wallet', payGuardedPrefixes);

  // The lists outlive the server in their process, and the wallet reads through this server's
  // database, which closes at stop. A later server may have added its own, so keep that one.
  await inputs.cleanup.defer(() => {
    takeoverGuardedTools.remove('wallet', payGuardedPrefixes);
    actionSettlers.remove('wallet', settler);
    inputs.cards.bindCards(false);
  });

  const readEntries = inputs.cards.readEntries;

  const tools = buildWalletTools({
    context,
    readEntries,
    pay: {
      service: inputs.cards,
      computer: inputs.computer.toolOptions,
      rates: buildFrankfurterRates({
        apiURL: inputs.ratesURL ?? defaultRatesURL,
        fetch: globalThis.fetch,
      }),
      conversionMargin: inputs.conversionMargin,
    },
  });

  return { ...tools, procedures: { context, readEntries } };
}
