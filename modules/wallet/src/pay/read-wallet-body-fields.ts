import type { Log } from '@heynixie/log/records';
import type { BodyFields, BodyFieldsRequest } from '@heynixie/policy/action';
import { readCardSummary } from '@heynixie/vault';
import { isSameMoney } from '@heynixie/wire/computer';
import { z } from 'zod';
import { payArguments } from './pay-arguments';

const windowSchema = z.object({
  account: z.string(),
  origin: z.string(),
  total: z.string().nullable(),
  charged: z.string(),
  cardCharge: z.string().optional(),
});

// The card of a purchase shows the card, the merchant, the declared amount, the total the guest read
// or "no total found", the cost in dollars with the card's currency beside it, and whether it
// repeats. A total that differs from the declared amount shows both. The card number is never on it.
export async function readWalletBodyFields(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  request: BodyFieldsRequest,
): Promise<BodyFields> {
  const args = payArguments.safeParse(request.input);
  const window = windowSchema.safeParse(request.expectWindow);

  if (request.tool !== 'wallet.pay' || !args.success || !window.success) {
    return { status: 'none' };
  }

  const summary = await readCardSummary(log, window.data.account);

  const label = summary?.label ?? 'forgotten';
  const merchant = URL.parse(window.data.origin)?.host ?? window.data.origin;
  const declared = `${args.data.amount.value} ${args.data.amount.currency}`;
  const total = window.data.total;
  const pageTotal = describeTotal(total, { declared, amount: args.data.amount });

  const charged =
    window.data.cardCharge === undefined
      ? window.data.charged
      : `${window.data.charged} (${window.data.cardCharge} on the card)`;

  return {
    status: 'fields',
    fields: {
      card: window.data.account,
      label,
      ...(summary === null || summary.group === '' ? {} : { group: summary.group }),
      ...(summary?.isForgotten === true ? { state: 'forgotten' } : {}),
      merchant,
      amount: declared,
      'page total': pageTotal,
      charged,
      repeats: args.data.repeats ?? 'no',
    },
    sentence: `Pay ${declared} for ${args.data.item} at ${merchant} with ${label}.`,
    approveLabel: 'Pay',
    hiddenFields: ['tab', 'submit', 'card', 'amount', 'repeats'],
  };
}

interface TotalFacts {
  readonly declared: string;
  readonly amount: { readonly value: string; readonly currency: string };
}

function describeTotal(total: string | null, facts: TotalFacts): string {
  if (total === null) {
    return 'no total found';
  }

  return isSameMoney(total, facts.amount)
    ? total
    : `${total}, which differs from the declared ${facts.declared}`;
}
