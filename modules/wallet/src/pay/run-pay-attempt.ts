import type { ActionAttempt, ProviderResponse } from '@heynixie/connectors/connector';
import { CredentialRemovedError } from '@heynixie/credentials';
import { refusePay } from './refuse-pay';
import { refuseRepeatInFlight } from './refuse-repeat-in-flight';
import { runPay } from './run-pay';
import { toProviderRefusal } from './to-provider-refusal';
import type { PayExpectation, PayToolOptions } from './types';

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
        'nixie restarted since the call was prepared, so it cannot tell the page is the same',
      ),
    );
  }

  // a payment that is filling now may turn unconfirmed, so a second one of the same amount to the
  // same site waits for its outcome
  const payment = `${expectation.merchant} ${String(expectation.amountMicros)} ${expectation.currency}`;

  if (options.paying.has(payment)) {
    return refuseRepeatInFlight();
  }

  options.paying.add(payment);

  const response = await runHeld(options, attempt, expectation).finally(() => {
    options.paying.delete(payment);
  });

  if (response.kind !== 'refused_retryable') {
    options.expectations.delete(attempt.actionHash);
  }

  return response;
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
