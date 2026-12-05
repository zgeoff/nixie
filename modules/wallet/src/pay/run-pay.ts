import { makeActionScans, refuseTabGone, sortCallResult } from '@heynixie/connectors/computer';
import type { ActionAttempt, ProviderResponse } from '@heynixie/connectors/connector';
import { createShortID } from '@heynixie/db/database';
import type { JSONObject } from '@heynixie/log/records';
import { buildFillScans, cardSecretSchema, redactSecretsInObject } from '@heynixie/vault';
import type { EntryFacts } from '@heynixie/vault';
import { parseMoneyTotal } from '@heynixie/wire/computer';
import type { ComputerReply } from '@heynixie/wire/computer';
import { payArguments } from './pay-arguments';
import type { PayArguments } from './pay-arguments';
import { pickPayAmbiguity } from './pick-pay-ambiguity';
import { pickPayRefusal } from './pick-pay-refusal';
import { readPayAction } from './read-pay-action';
import { refusePay } from './refuse-pay';
import { toProviderRefusal } from './to-provider-refusal';
import type { PayExpectation, PayToolOptions } from './types';
import { writePayFailure } from './write-pay-failure';
import { writePurchaseRecorded } from './write-purchase-recorded';
import type { SubmittingPurchase } from './write-purchase-submitting';
import { writePurchaseSubmitting } from './write-purchase-submitting';

// the longest a fill may take: the guest's own work, and the wait for a bank's check
const fillTimeoutMs = 60_000 + 300_000;

// The payment broker: checks the card is the version the user approved, writes `purchase.submitting`
// and sends the fill frame to the guest, which clicks only while the page's total is the bound one.
// The secret lives inside this one call, and nothing logs the frame.
export async function runPay(
  options: PayToolOptions,
  attempt: ActionAttempt,
  expectation: PayExpectation,
): Promise<ProviderResponse> {
  const args = payArguments.parse(attempt.arguments);
  const guestTab = options.computer.computer.tabs.find(args.tab);

  if (guestTab === null) {
    return toProviderRefusal(refuseTabGone(options.computer, args.tab));
  }

  const entry = await options.service.readEntryFacts(expectation.account);

  if (entry === null || entry.state === 'forgotten' || entry.version !== expectation.version) {
    return refuseEntryChanged(expectation.account);
  }

  const action = await readPayAction(options.context, attempt.actionID);

  if (action === null) {
    return { kind: 'refused', reason: 'UNKNOWN_ACTION: the action has no row' };
  }

  const submitting = buildSubmitting({
    attempt,
    expectation,
    entry,
    args,
    approval: action.approval,
  });

  const scans = makeActionScans(options.computer);

  const filled = await options.service.fillEntry(
    { account: expectation.account, expectedVersion: expectation.version },
    async (sealed) => {
      const secret = cardSecretSchema.parse(JSON.parse(sealed));

      await writePurchaseSubmitting(options.context, { taskID: action.taskID, submitting });

      return {
        secret,
        called: await options.computer.computer.call({
          timeoutMs: fillTimeoutMs,
          ...buildFillScans(scans, {
            secrets: [secret.number],
            codes: [secret.code],
            origins: [expectation.origin, ...entry.frameOrigins],
            guard: options.service.guard,
          }),
          request: {
            op: 'fill',
            tab: guestTab,
            expectOrigin: expectation.origin,
            expectURL: expectation.url,
            fields: [
              { role: 'card_number', value: secret.number },
              { role: 'card_expiry', value: secret.expiry },
              { role: 'card_code', value: secret.code },
            ],
            frameOrigins: [...entry.frameOrigins],
            submit: { element: args.submit, expectTotal: expectation.total },
          },
        }),
      };
    },
  );

  if (filled.kind === 'not_found' || filled.kind === 'changed') {
    return refuseEntryChanged(expectation.account);
  }

  if (filled.kind === 'locked') {
    return toProviderRefusal(
      refusePay(
        'TAP_REQUIRED',
        'the card is locked and its fresh tap is not held, so nothing was filled',
      ),
    );
  }

  const held = [filled.result.secret.number, filled.result.secret.code];
  const called = filled.result.called;

  // the guest may have clicked before it stopped answering, so the outcome is not known
  if (called.status === 'failed' || called.status === 'out_of_memory') {
    return {
      kind: 'ambiguous',
      reason: `the computer stopped answering during the payment, so nobody knows whether it was submitted`,
    };
  }

  const sorted = sortCallResult(called);

  if (sorted.kind === 'refused') {
    return redactResponse(toProviderRefusal(sorted.result), held);
  }

  if (sorted.reply.kind !== 'filled' && sorted.reply.kind !== 'fill-refused') {
    return toProviderRefusal(
      refusePay('COMPUTER_FAILED', 'the browser did not answer the fill with a fill reply'),
    );
  }

  await writePayFailure(
    options,
    {
      account: expectation.account,
      guestTab,
      frameOrigins: entry.frameOrigins,
      scans,
      heldSecrets: held,
    },
    sorted.reply,
  );

  const settled = await settleReply(options, sorted.reply, { args, submitting, expectation });

  return redactResponse(settled, held);
}

function refuseEntryChanged(account: string): ProviderResponse {
  return toProviderRefusal(
    refusePay(
      'ENTRY_CHANGED',
      `${account} changed after it was approved, so nothing was filled. Ask again`,
    ),
  );
}

interface SubmittingFacts {
  readonly attempt: ActionAttempt;
  readonly expectation: PayExpectation;
  readonly entry: EntryFacts;
  readonly args: PayArguments;
  readonly approval: string;
}

function buildSubmitting(facts: SubmittingFacts): SubmittingPurchase {
  return {
    actionID: facts.attempt.actionID,
    attempt: facts.attempt.attempt,
    purchase: createShortID(),
    amountMicros: facts.expectation.amountMicros,
    currency: facts.expectation.currency,
    chargedMicros: facts.expectation.chargedMicros,
    rate: facts.expectation.rate,
    merchant: facts.expectation.merchant,
    approval: facts.approval,
    card: facts.entry.fingerprint ?? '',
    repeats: facts.args.repeats ?? null,
  };
}

// dots out the card's number and code from what the model and the action's record read
function redactResponse(response: ProviderResponse, held: readonly string[]): ProviderResponse {
  if (response.kind === 'success') {
    return { ...response, result: redactSecretsInObject(response.result, held) };
  }

  const redacted = redactSecretsInObject({ reason: response.reason }, held)['reason'];

  return { ...response, reason: typeof redacted === 'string' ? redacted : '' };
}

type FillReply = Extract<ComputerReply, { kind: 'filled' | 'fill-refused' }>;

interface PayFacts {
  readonly args: PayArguments;
  readonly submitting: SubmittingPurchase;
  readonly expectation: PayExpectation;
}

async function settleReply(
  options: PayToolOptions,
  reply: FillReply,
  facts: PayFacts,
): Promise<ProviderResponse> {
  if (!reply.ok) {
    // a failure that the browser reports after it typed may come after the click
    return reply.reason === 'failed' && reply.hasFilled
      ? {
          kind: 'ambiguous',
          reason:
            'the browser failed after it filled the card, so nobody knows whether it was submitted',
        }
      : toProviderRefusal(pickPayRefusal(reply, facts.args.tab));
  }

  // the click went out, so only the user's answer writes the purchase record
  const ambiguity = pickPayAmbiguity(reply);

  if (ambiguity !== null) {
    return { kind: 'ambiguous', reason: ambiguity };
  }

  const pageTotal = readPageTotalMicros(reply.pageTotal);

  await writePurchaseRecorded(options.context, {
    submitting: facts.submitting,
    item: facts.args.item,
    pageTotalMicros: pageTotal,
  });

  const result: JSONObject = {
    status: 'paid',
    purchase: facts.submitting.purchase,
    merchant: facts.expectation.merchant,
    ...(reply.pageTotal === null ? {} : { pageTotal: reply.pageTotal }),
    charged: `${(facts.expectation.chargedMicros / 1_000_000).toFixed(2)} USD`,
    ...(facts.expectation.cardCharge === null ? {} : { cardCharge: facts.expectation.cardCharge }),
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
