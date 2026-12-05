import type { JSONObject } from '@heynixie/log/records';
import { buildActionHash } from '@heynixie/policy/action';
import type { DirectResult, Prepared, ToolRun } from '@heynixie/tools/definition';
import { findCurrencyDigits, parseMoneyAmount } from '@heynixie/wire/computer';
import { buildCharge } from './build-charge';
import { canLiftPay } from './can-lift-pay';
import { payArguments } from './pay-arguments';
import { readCardCharge } from './read-card-charge';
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
// attempt. The card's version and the total the guest saw go inside the hashed call, so an approval
// covers this card entry and this total alone. The tab's origin comes from the guest.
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

  const rate =
    currency === 'USD' ? null : await readPayRate(options, { from: currency, to: 'USD' });

  if (currency !== 'USD' && rate === null) {
    return refusePay(
      'NO_RATE',
      `nixie has no exchange rate from ${currency} to dollars, so it cannot check the purchase against a budget. Ask the user to buy it, or pick a site that prices in another currency`,
    );
  }

  const charge = buildCharge(amount, currency, rate, options.conversionMargin);

  const cardCharge = await readCardCharge(options, {
    cardCurrency: card.currency,
    chargedMicros: charge.chargedMicros,
  });

  const charged = `${(charge.chargedMicros / 1_000_000).toFixed(2)} USD`;

  const window: JSONObject = {
    account: card.account,
    origin: tab.origin,
    entryVersion: card.version,
    total: tab.total,
    charged,
    ...(cardCharge === null ? {} : { cardCharge }),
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
    chargedMicros: charge.chargedMicros,
    rate: charge.rate,
    cardCharge,
    amountMicros: charge.amountMicros,
    currency,
  });

  const canLift = canLiftPay({
    total: tab.total,
    declared: { value: amount, currency },
    isCardLocked: card.isLocked,
    hasBudget: card.budget !== null,
    isRepeating: args.repeats !== undefined,
  });

  return {
    destinations: [tab.host],
    entryGroup: card.groupShortID,
    amount: charge.chargedMicros / 1_000_000,
    expectURL: tab.url,
    expectWindow: window,

    // a call that fills the secret of a locked card asks whatever a rule says, and takes the
    // owner's fresh tap, because only that tap opens the secret
    ...(card.isLocked ? { alwaysAsk: true } : {}),
    ...(canLift ? {} : { canLift: false }),

    // only a lift on the card's own budget may pass the purchase
    ...(card.budget === null ? {} : { liftBudget: card.budget }),
  };
}
