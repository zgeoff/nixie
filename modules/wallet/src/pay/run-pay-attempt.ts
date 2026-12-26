import type { StagedFile } from '@heynixie/files';
import { NeedsUserError, SendRefusedError } from '@heynixie/kernel';
import type { FillReport, FillRequest } from '@heynixie/secrets';
import { toSettledResult } from '@zgeoff/std';
import type { CheckoutView, Landing, PayPlan, WalletAttempt } from '../types.ts';
import { buildStopRefusal } from './build-stop-refusal.ts';
import type { PayIntent } from './pay-intent.ts';
import { pickLandingIssue } from './pick-landing-issue.ts';
import type { PayTarget } from './pick-pay-target.ts';
import { readReadyPayment } from './read-ready-payment.ts';
import type { Refused } from './wallet-refusal.ts';
import { writePaymentStarted } from './write-payment-started.ts';

export type PayAttempt =
  | {
      // Nothing was typed.
      readonly kind: 'unsent';
      readonly refusal: Refused;

      // a copy of the page, stored and not yet a file, or null when nixie could make none
      readonly page: StagedFile | null;
    }
  | {
      readonly kind: 'paid';

      // what the page shows after the payment, or null when nixie has no page from after it
      readonly text: string | null;
    }

  // Something was typed, and nobody can tell what came of it.
  | {
      readonly kind: 'unconfirmed';
      readonly reason: string;
      readonly text: string | null;
      readonly page: StagedFile | null;
    };

// Types the card into the page as it was approved and presses pay, once. It notes that it is about to
// before it does, so nothing tries the payment again after a crash.
export async function runPayAttempt<View extends CheckoutView>(
  plan: Pick<PayPlan<View>, 'cards' | 'checkout' | 'conversionMargin' | 'files'>,
  intent: PayIntent,
  context: WalletAttempt,
): Promise<PayAttempt> {
  const ready = await context.read((tx) => readReadyPayment(plan, tx, intent));

  if (ready.kind === 'refused') {
    return { kind: 'unsent', refusal: ready, page: null };
  }

  const request = buildFillRequest(plan, ready, intent, context);

  // You may have been asked again after the call was queued, such as once its rate was too old.
  const allowedBy = context.times.approvedAtMs === null ? intent.allowedBy : 'approval';

  await context.write((tx) => writePaymentStarted(tx, intent, allowedBy));

  // Read the receipt before secrets scrubs the report and releases the card's values.
  const state: { landing: Landing | null } = { landing: null };

  const report = await fillCheckout(plan, request, ready.view, async (filled) => {
    if (filled.kind === 'stopped') {
      return filled;
    }

    const landing = await readLanding(plan, ready, context.signal);

    state.landing = landing;

    return landing?.text !== undefined && pickLandingIssue(landing, ready.view.origin) === null
      ? { ...filled, page: { text: landing.text } }
      : filled;
  });

  if (report === null) {
    return {
      kind: 'unconfirmed',
      reason:
        'The computer stopped answering during the payment, so the payment may have gone through',
      text: null,
      page: null,
    };
  }

  if (report.kind === 'stopped') {
    const page = await readFailedPage(plan, ready.view, context.signal);

    return report.hasFilled
      ? {
          kind: 'unconfirmed',
          reason:
            'nixie stopped after it began to type the card and before it pressed pay, so the page may have sent the card on its own',
          text: report.page?.text ?? null,
          page,
        }
      : { kind: 'unsent', refusal: buildStopRefusal(report.at), page };
  }

  const landing = state.landing;

  if (landing === null) {
    return {
      kind: 'unconfirmed',
      reason:
        'nixie pressed pay and could not read the page after that, so the payment may have gone through',
      text: report.page.text,
      page: null,
    };
  }

  const issue = pickLandingIssue(landing, ready.view.origin);

  const text =
    landing.bankCheck === 'passed' && (issue !== null || landing.text === undefined)
      ? null
      : report.page.text;

  return issue === null
    ? { kind: 'paid', text }
    : {
        kind: 'unconfirmed',
        reason: issue,
        text,
        page: landing.hasMoved ? null : await readFailedPage(plan, ready.view, context.signal),
      };
}

function buildFillRequest<View extends CheckoutView>(
  plan: Pick<PayPlan<View>, 'cards'>,
  ready: PayTarget<View>,
  intent: PayIntent,
  context: WalletAttempt,
): FillRequest {
  const secrets = plan.cards.seal(ready.card);
  const total = ready.view.total;

  return {
    attempt: context,
    tab: ready.view.tab,
    fields: [
      { control: ready.fields.number, secret: secrets.number },
      { control: ready.fields.expiry, secret: secrets.expiry },
      { control: ready.fields.code, secret: secrets.code },
    ],
    ...(total === null ? {} : { expect: [{ control: total.control, text: total.text }] }),
    submit: intent.submit,
  };
}

// Null when the browser may have typed and gives no report.
async function fillCheckout<View extends CheckoutView>(
  plan: Pick<PayPlan<View>, 'checkout'>,
  request: FillRequest,
  view: View,
  finish: (report: FillReport) => Promise<FillReport>,
): Promise<FillReport | null> {
  try {
    return await plan.checkout.fill(request, view, finish);
  } catch (error) {
    // Only these prove that nothing was typed, such as a card that needs a fresh tap.
    if (
      (error instanceof SendRefusedError || error instanceof NeedsUserError) &&
      error.changed === 'nothing'
    ) {
      throw error;
    }

    return null;
  }
}

// The browser proves only that its look at the page did nothing. The fill before it may have paid, so
// a look that fails is no refusal.
async function readLanding<View extends CheckoutView>(
  plan: Pick<PayPlan<View>, 'checkout'>,
  ready: PayTarget<View>,
  signal: AbortSignal,
): Promise<Landing | null> {
  const landing = await toSettledResult(
    plan.checkout.readLanding(ready.view, {
      paymentOrigins: ready.fields.frames,
      receiptOrigin: ready.view.origin,
      signal,
    }),
  );

  return landing.status === 'fulfilled' ? landing.value : null;
}

// A page that gives no copy never fails the call.
async function readFailedPage<View extends CheckoutView>(
  plan: Pick<PayPlan<View>, 'checkout' | 'files'>,
  view: View,
  signal: AbortSignal,
): Promise<StagedFile | null> {
  const staged = await toSettledResult(
    (async () => {
      const bytes = await plan.checkout.readPageCopy(view, signal);

      return plan.files.stage({ name: 'page.html', mediaType: 'text/html', bytes });
    })(),
  );

  return staged.status === 'fulfilled' ? staged.value : null;
}
