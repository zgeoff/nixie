import type { ProviderResponse } from '@heynixie/connectors/connector';
import type { JSONObject } from '@heynixie/log/records';
import { parseMoneyTotal } from '@heynixie/wire/computer';
import type { ComputerReply } from '@heynixie/wire/computer';
import type { PayArguments } from './pay-arguments';
import { pickPayAmbiguity } from './pick-pay-ambiguity';
import { pickPayRefusal } from './pick-pay-refusal';
import { pickUnconfirmedReason } from './pick-unconfirmed-reason';
import { toProviderRefusal } from './to-provider-refusal';
import type { PayExpectation, PayToolOptions } from './types';
import { writePurchaseRecorded } from './write-purchase-recorded';
import type { SubmittingPurchase } from './write-purchase-submitting';

export interface PayFacts {
  readonly args: PayArguments;
  readonly submitting: SubmittingPurchase;
  readonly expectation: PayExpectation;
}

// A purchase that nixie could not confirm. The click may have gone out, so the purchase counts as
// spent until the user marks it as never charged, and nothing asks the user.
export async function settleUnconfirmed(
  options: PayToolOptions,
  facts: PayFacts,
  reason: string,
): Promise<ProviderResponse> {
  await writePurchaseRecorded(options.context, {
    submitting: facts.submitting,
    item: facts.args.item,
    pageTotalMicros: facts.submitting.pageTotalMicros ?? null,
    status: 'unconfirmed',
  });

  const result: JSONObject = {
    status: 'unconfirmed',
    purchase: facts.submitting.purchase,
    merchant: facts.expectation.merchant,
    note: `${reason}. The purchase is on the wallet page as unconfirmed. Tell the user to check the bank's app. Another payment of the same amount to this site waits for the user's approval until they mark this one as never charged`,
  };

  return { kind: 'success', result };
}

type FillReply = Extract<ComputerReply, { kind: 'filled' | 'fill-refused' }>;

export async function settleReply(
  options: PayToolOptions,
  reply: FillReply,
  facts: PayFacts,
): Promise<ProviderResponse> {
  if (!reply.ok) {
    // once a card part may have reached the page, the page may have submitted on its own
    return reply.hasFilled
      ? settleUnconfirmed(options, facts, pickUnconfirmedReason(reply.stoppedAt))
      : toProviderRefusal(pickPayRefusal(reply, facts.args.tab));
  }

  const ambiguity = pickPayAmbiguity(reply);

  if (ambiguity !== null) {
    return settleUnconfirmed(options, facts, ambiguity);
  }

  const pageTotal = readPageTotalMicros(reply.pageTotal);

  await writePurchaseRecorded(options.context, {
    submitting: facts.submitting,
    item: facts.args.item,
    pageTotalMicros: pageTotal,
    status: 'paid',
  });

  const result: JSONObject = {
    status: 'paid',
    purchase: facts.submitting.purchase,
    merchant: facts.expectation.merchant,
    ...(reply.pageTotal === null ? {} : { pageTotal: reply.pageTotal }),
    ...(facts.expectation.chargedMicros === null
      ? {}
      : { charged: `${(facts.expectation.chargedMicros / 1_000_000).toFixed(2)} USD` }),
    tab: facts.args.tab,
    url: reply.page.url,
    text: reply.page.text,
  };

  return { kind: 'success', result };
}

function readPageTotalMicros(pageTotal: string | null): number | null {
  const parsed = pageTotal === null ? null : parseMoneyTotal(pageTotal);

  return parsed === null ? null : Math.round(Number(parsed.amount) * 1_000_000);
}
