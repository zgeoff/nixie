import type { JSONObject } from '@heynixie/log/records';
import { buildActionHash } from '@heynixie/policy/action';
import type { DirectResult, Prepared, ToolRun } from '@heynixie/tools/definition';
import {
  findCurrencyDigits,
  isSameMoney,
  parseMoneyAmount,
  parseMoneyTotal,
} from '@heynixie/wire/computer';
import { probeUnconfirmedRepeat } from '../read/probe-unconfirmed-repeat';
import { buildCharge } from './build-charge';
import { payArguments } from './pay-arguments';
import { isCardFacts, readPayCard } from './read-pay-card';
import { readPayRate } from './read-pay-rate';
import { isPayTab, readPayTab } from './read-pay-tab';
import { refusePay } from './refuse-pay';
import type { PayToolOptions } from './types';

export interface PayPreparation {
  readonly input: JSONObject;
  readonly run: ToolRun;
}

// Reads the card, the tab and the day's rate before the decision, and keeps what it read for the
// attempt. A page whose total differs from the declared amount refuses. The card's version and the
// total go inside the hashed call, so an approval covers this card entry and this total alone.
export async function preparePayCall(
  options: PayToolOptions,
  preparation: PayPreparation,
): Promise<DirectResult | Prepared> {
  const args = payArguments.parse(preparation.input);
  const currency = args.amount.currency;
  const amount = parseMoneyAmount(args.amount.value, currency);

  if (findCurrencyDigits(currency) === null || amount === null || Number(amount) <= 0) {
    return refusePay(
      'BAD_AMOUNT',
      'amount.value must be a decimal above 0 with no more digits than the currency has, and amount.currency an ISO code in capitals, such as 8.00 and EUR',
    );
  }

  const card = await readPayCard(options, args.card);

  if (!isCardFacts(card)) {
    return card;
  }

  const tab = await readPayTab(options, { tab: args.tab, run: preparation.run });

  if (!isPayTab(tab)) {
    return tab;
  }

  if (tab.total !== null && !isSameMoney(tab.total, { value: amount, currency })) {
    return refusePay(
      'TOTAL_MISMATCH',
      `the page shows ${tab.total}, not ${amount} ${currency}. Read the page again and declare the amount it shows`,
      { pageTotal: tab.total },
    );
  }

  const rate =
    currency === 'USD' ? null : await readPayRate(options, { from: currency, to: 'USD' });

  const charge = buildCharge(amount, currency, rate, options.conversionMargin);

  const charged =
    charge.chargedMicros === null ? null : `${(charge.chargedMicros / 1_000_000).toFixed(2)} USD`;

  const isRepeat = await probeUnconfirmedRepeat(options.context, {
    merchant: tab.host,
    amountMicros: charge.amountMicros,
    currency,
  });

  const window: JSONObject = {
    account: card.account,
    origin: tab.origin,
    entryVersion: card.version,
    total: tab.total,
    charged,
  };

  const hash = buildActionHash({
    tool: 'wallet.pay',
    input: preparation.input,
    destinations: [tab.host.normalize('NFC')],
    deadlineAt: null,
    expectURL: tab.url,
    expectWindow: window,
  });

  options.expectations.set(hash, {
    account: card.account,
    version: card.version,
    origin: tab.origin,
    url: tab.url,
    merchant: tab.host,
    total: tab.total,
    pageTotalMicros: readTotalMicros(tab.total),
    chargedMicros: charge.chargedMicros,
    rate: charge.rate,
    amountMicros: charge.amountMicros,
    currency,

    // an identical call that is still queued shares this hash, and its decision never saw the
    // repeat, so a later call never marks it as one
    isRepeat: isRepeat && options.expectations.get(hash)?.isRepeat !== false,
  });

  return {
    destinations: [tab.host],
    entryGroup: card.groupShortID,
    ...(charge.chargedMicros === null ? {} : { amount: charge.chargedMicros / 1_000_000 }),
    expectURL: tab.url,
    expectWindow: window,

    // a call that fills the secret of a locked card asks whatever a rule says, and takes the
    // user's fresh tap, because only that tap opens the secret. So does a call that repeats an
    // unconfirmed purchase, because the first one may have charged the card.
    ...(card.isLocked || isRepeat ? { alwaysAsk: true } : {}),
  };
}

function readTotalMicros(total: string | null): number | null {
  const parsed = total === null ? null : parseMoneyTotal(total);

  return parsed === null ? null : Math.round(Number(parsed.amount) * 1_000_000);
}
