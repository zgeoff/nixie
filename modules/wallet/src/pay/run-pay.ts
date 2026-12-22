import { makeActionScans, refuseTabGone, sortCallResult } from '@heynixie/connectors/computer';
import type { ActionAttempt, ProviderResponse } from '@heynixie/connectors/connector';
import type { GuardedValue } from '@heynixie/egress/credential';
import { scrubJSONObject } from '@heynixie/tools/definition';
import { buildCardHeldValues, buildFillScans, cardSecretSchema } from '@heynixie/vault';
import type { VaultGuard } from '@heynixie/vault';
import { readUnconfirmedRepeat } from '../read/read-unconfirmed-repeat';
import { buildSubmitting } from './build-submitting';
import { isRepeatRefused } from './is-repeat-refused';
import { payArguments } from './pay-arguments';
import type { PickedFrames } from './probe-picked-frames';
import { probePickedFrames } from './probe-picked-frames';
import { readPayAction } from './read-pay-action';
import { refuseEntryChanged } from './refuse-entry-changed';
import { refusePay } from './refuse-pay';
import { refuseTapRequired } from './refuse-tap-required';
import { refuseUnconfirmedRepeat } from './refuse-unconfirmed-repeat';
import type { PayFacts } from './settle-reply';
import { settleReply, settleUnconfirmed } from './settle-reply';
import { toProviderRefusal } from './to-provider-refusal';
import type { PayExpectation, PayToolOptions } from './types';
import { writePayFailure } from './write-pay-failure';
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

  const repeatedSequence = await readUnconfirmedRepeat(options.context, expectation);

  if (
    isRepeatRefused({
      repeatedSequence,
      allowedBy: action.allowedBy,
      callSequence: action.callSequence,
    })
  ) {
    return refuseUnconfirmedRepeat();
  }

  const submitting = buildSubmitting({
    attempt,
    expectation,
    entry,
    args,
    action,
    now: options.context.clock.now(),
  });

  const picked: PickedFrames = { origins: new Set(), holdsKey: false, cancel: null };
  const scans = makeActionScans(options.computer);

  const filled = await options.service.fillEntry(
    { account: expectation.account, expectedVersion: expectation.version },
    async (sealed) => {
      const secret = cardSecretSchema.parse(JSON.parse(sealed));

      await writePurchaseSubmitting(options.context, { taskID: action.taskID, submitting });

      // read here, inside the call that holds the tap's key: the guest's answers run elsewhere
      picked.holdsKey = options.service.readHeldKey(entry.entryID) !== null;

      const cardScans = buildFillScans(scans, {
        secrets: [secret.number],
        codes: [secret.code],
        sender: { top: expectation.origin, picked: () => [...picked.origins] },
        guard: options.service.guard,
      });

      return {
        secret,
        called: await options.computer.computer.call({
          timeoutMs: fillTimeoutMs,
          ...cardScans,
          probePickedFrames: (origins) =>
            probePickedFrames(options, { expectation, picked }, origins),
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
    return refuseTapRequired();
  }

  const held = buildCardHeldValues(expectation.account, filled.result.secret);
  const called = filled.result.called;

  // the broker cancelled the fill when the guest asked for its pass, before the guest typed anything
  if (picked.cancel === 'changed') {
    return refuseEntryChanged(expectation.account);
  }

  if (picked.cancel === 'locked') {
    return refuseTapRequired();
  }

  const facts: PayFacts = { args, submitting, expectation };

  // the guest may have clicked before it stopped answering, so nobody knows whether it was submitted
  if (called.status === 'failed' || called.status === 'out_of_memory') {
    const reason =
      'the computer stopped answering during the payment, so nobody knows whether it was submitted';

    const settled = await settleUnconfirmed(options, facts, reason);

    return redactPayResponse(options.service.guard, settled, held);
  }

  const sorted = sortCallResult(called);

  if (sorted.kind === 'refused') {
    return redactPayResponse(options.service.guard, toProviderRefusal(sorted.result), held);
  }

  if (sorted.reply.kind !== 'filled' && sorted.reply.kind !== 'fill-refused') {
    return toProviderRefusal(
      refusePay('COMPUTER_FAILED', 'the browser did not answer the fill with a fill reply'),
    );
  }

  await writePayFailure(
    options,
    { account: expectation.account, guestTab, scans, heldSecrets: held },
    sorted.reply,
  );

  const settled = await settleReply(options, sorted.reply, facts);

  return redactPayResponse(options.service.guard, settled, held);
}

// Cuts the vault's secrets, and each card value the fill typed, out of what the model and the
// action's record read
async function redactPayResponse(
  guard: Pick<VaultGuard, 'readScrubber'>,
  response: ProviderResponse,
  held: readonly GuardedValue[],
): Promise<ProviderResponse> {
  const scrub = await guard.readScrubber(held);

  return response.kind === 'success'
    ? { ...response, result: scrubJSONObject(response.result, scrub) }
    : { ...response, reason: scrub(response.reason) };
}
