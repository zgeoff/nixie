import type { ActionAttempt, ProviderResponse } from '@heynixie/connectors/connector';
import { CredentialRemovedError } from '@heynixie/credentials';
import { collectSameMarkCurrencies } from '@heynixie/wire/computer';
import { probeActionOpen } from './probe-action-open';
import { refusePay } from './refuse-pay';
import { refuseRepeatInFlight } from './refuse-repeat-in-flight';
import { runPay } from './run-pay';
import { toProviderRefusal } from './to-provider-refusal';
import type { HeldPayment, PayExpectation, PayToolOptions } from './types';

// Runs one attempt of an approved payment and sorts its outcome for the action queue. A refusal ends
// the action with its code and its sentence, and a busy computer asks the queue to retry, so it
// keeps what the attempt expects of the page for the next one.
export async function runPayAttempt(
  options: PayToolOptions,
  attempt: ActionAttempt,
): Promise<ProviderResponse> {
  const expectation = options.expectations.get(attempt.actionHash);

  if (expectation === undefined) {
    return toProviderRefusal(
      refusePay(
        'PAGE_CHANGED',
        'nixie restarted, or an identical payment ran first, since the call was prepared, so it cannot tell the page is the same',
      ),
    );
  }

  // a payment that is filling now, or that failed and waits for the user's answer, may have charged
  // the card, so a second one of the same amount to the same site waits for its outcome
  const payment = buildPaymentKey(expectation);
  const holder = options.paying.get(payment);
  const isHeld = holder === undefined ? false : await probeHeld(options, holder);

  // another waiting payment may have taken the hold while this one read the holder's action
  if (isHeld || options.paying.get(payment) !== holder) {
    return refuseRepeatInFlight();
  }

  const held = { actionID: attempt.actionID, isFilling: true };

  options.paying.set(payment, held);

  // a throw leaves the payment held, because the action then waits for the user's answer with no
  // purchase recorded
  const response = await runHeld(options, attempt, expectation).finally(() => {
    held.isFilling = false;
  });

  options.paying.delete(payment);

  if (response.kind !== 'refused_retryable') {
    options.expectations.delete(attempt.actionHash);
  }

  return response;
}

// a page in bare dollars lets the call name any dollar, so every dollar counts as one currency here
function buildPaymentKey(expectation: PayExpectation): string {
  const [currency] = collectSameMarkCurrencies(expectation.currency);

  return `${expectation.merchant} ${String(expectation.amountMicros)} ${currency ?? expectation.currency}`;
}

function probeHeld(options: PayToolOptions, holder: HeldPayment): Promise<boolean> {
  return holder.isFilling
    ? Promise.resolve(true)
    : probeActionOpen(options.context, holder.actionID);
}

async function runHeld(
  options: PayToolOptions,
  attempt: ActionAttempt,
  expectation: PayExpectation,
): Promise<ProviderResponse> {
  try {
    // a locked card's secret reads only inside the key that the action's tap holds open
    return await options.service.holdTap(attempt.actionID, () =>
      runPay(options, attempt, expectation),
    );
  } catch (error) {
    if (error instanceof CredentialRemovedError) {
      return toProviderRefusal(
        refusePay(
          'ENTRY_CHANGED',
          `${expectation.account} was forgotten after it was approved, so nothing was filled. Ask again`,
        ),
      );
    }

    throw error;
  }
}
