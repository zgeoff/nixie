import type { RateSource } from '@heynixie/budgets';
import type { ComputerToolOptions } from '@heynixie/connectors/computer';
import type { VaultService } from '@heynixie/vault';
import type { ComputerReply } from '@heynixie/wire/computer';
import type { WalletContext } from '../types';

type FilledReply = Extract<ComputerReply, { kind: 'filled' }>;

// What the guest saw after the submit: the origin the card was typed on, and the page it landed on
export type PayLanding = Pick<FilledReply, 'bankCheck' | 'hasCardField' | 'origin'> & {
  readonly page: Pick<FilledReply['page'], 'url'>;
};

// What wallet.pay checked when it prepared a call, and its action finds again when it runs
export interface PayExpectation {
  readonly account: string;

  // the card entry's version, which the approval covers
  readonly version: number;
  readonly origin: string;
  readonly url: string;

  // the merchant's site place: the host of the tab
  readonly merchant: string;

  // the total the guest read when it prepared the call, which the approval binds; null for none
  readonly total: string | null;

  // the total in micros of the page's currency, or null for none
  readonly pageTotalMicros: number | null;

  // USD micros, or null when the rate source had no rate
  readonly chargedMicros: number | null;

  // the exchange rate and its date, null when the page is in USD
  readonly rate: string | null;
  readonly amountMicros: number;
  readonly currency: string;
}

export interface PayToolOptions {
  readonly service: Pick<
    VaultService,
    | 'readEntryFacts'
    | 'readEntries'
    | 'readHeldKey'
    | 'fillEntry'
    | 'guard'
    | 'holdTap'
    | 'writeFillFailure'
  >;

  // what the computer's own tools run on
  readonly computer: ComputerToolOptions;
  readonly context: WalletContext;
  readonly rates: RateSource;

  // the fraction added to a purchase that the page prices in another currency than dollars
  readonly conversionMargin: number;

  // the expectation of each prepared call, by the hash its action is queued under
  readonly expectations: Map<string, PayExpectation>;

  // the action that holds each payment, by its merchant, amount and currency, while the payment
  // fills or waits for the user to say whether it happened
  readonly paying: Map<string, HeldPayment>;
}

export interface HeldPayment {
  readonly actionID: string;
  isFilling: boolean;
}
