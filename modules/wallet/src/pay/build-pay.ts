import { done } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { ITEM_KINDS, ITEM_SUBJECT_TYPE, MICROS, PURCHASE_SUBJECT_TYPE } from '../constants.ts';
import type { CheckoutView, PayPlan, WalletApplyTx, WalletKit } from '../types.ts';
import { buildPayDescription } from './build-pay-description.ts';
import { buildPayImpact } from './build-pay-impact.ts';
import type { PayInput, buildPayInput } from './build-pay-input.ts';
import { payIntent } from './pay-intent.ts';
import type { PayIntent } from './pay-intent.ts';
import { buildPayOutput, payOutput } from './pay-output.ts';
import type { PayOutput } from './pay-output.ts';
import { pickPayTarget } from './pick-pay-target.ts';
import type { PayTarget } from './pick-pay-target.ts';
import { readPayFacts } from './read-pay-facts.ts';
import { readStarted } from './read-started.ts';
import { runPayAttempt } from './run-pay-attempt.ts';
import type { PayAttempt } from './run-pay-attempt.ts';
import { walletRefusal } from './wallet-refusal.ts';
import type { WalletRefusal } from './wallet-refusal.ts';
import { writePurchased } from './write-purchased.ts';
import { writeUnconfirmedEnd } from './write-unconfirmed-end.ts';
import type { UnconfirmedPlan } from './write-unconfirmed-end.ts';

// A bank's check may take 5 of these minutes.
const TIME_LIMIT_MS = 6 * 60_000;
const SECRET_SUBJECT_TYPE = 'secrets.secret';

interface PayOptions<View extends CheckoutView>
  extends PayPlan<View>, Pick<UnconfirmedPlan, 'deliver'> {
  readonly input: ReturnType<typeof buildPayInput>;
}

// Pays at a checkout with one of your cards. The assistant never sees the card.
export function buildPay<View extends CheckoutView>(kit: WalletKit, plan: PayOptions<View>) {
  return kit.operation<PayInput, PayOutput, WalletRefusal, undefined, PayIntent, PayAttempt>({
    description: [
      'Pays at a checkout that you have read, with one of the cards in the vault.',
      'You never see the card: its number, expiry and code are typed and the payment is submitted in one step, only while the total on the page is the one that you declared.',
      'Declare the amount that the page shows in its own currency, and what you buy in item.',
      'If the result is unconfirmed, check the page, a receipt or the shop’s order list. Use wallet_mark_paid if the payment went through or wallet_mark_not_charged if you confirm that it did not.',
      `If you still cannot tell whether it went through, leave it unconfirmed and ask ${plan.ownerName} to check the bank's app. A second payment could charge the card twice.`,
      'wallet_read lists the cards, and wallet_cancel marks a subscription as cancelled once you cancelled it on the site.',
    ].join(' '),
    input: plan.input,
    content: ['item'],
    output: payOutput,
    refusal: walletRefusal,
    describeRefusal: (refusal) => refusal.message,
    effects: [
      'wallet.pay',
      'wallet.repeat-unconfirmed',
      'wallet.unclear-total',
      'wallet.open-locked',
    ],
    pins: { viewID: 'any', submit: 'any' },

    // The result draws nothing from the card's secret, so activity doesn't list it as a source.
    sources: (_output, reads: readonly SubjectRef[]) =>
      reads.filter((read) => read.type !== SECRET_SUBJECT_TYPE),
    check: async (input, tx) => {
      const facts = await readPayFacts(plan, tx, input);

      const target = pickPayTarget(facts);

      return target.kind === 'refused' ? target : undefined;
    },
    impact: async (input, tx) => {
      const facts = await readPayFacts(plan, tx, input);

      return buildPayImpact(facts);
    },
    describe: async (input, tx) => {
      const facts = await readPayFacts(plan, tx, input);

      const target = pickPayTarget(facts);

      // The check found it a moment ago. When it went since, the call ends here.
      if (target.kind === 'refused') {
        throw new Error(target.refusal.message);
      }

      return buildPayDescription(input, target);
    },
    apply: async (tx, input) => {
      const facts = await readPayFacts(plan, tx, input);

      const target = pickPayTarget(facts);

      if (target.kind === 'refused') {
        return target;
      }

      const item = tx.newSubject(ITEM_SUBJECT_TYPE);

      await tx.append({
        kind: ITEM_KINDS.kept,
        subject: item,

        payload: { item: input.item },
      });

      return tx.send(buildIntent(tx, input, target, item.id));
    },
    send: {
      intent: payIntent,

      // shared with the browser's own acts
      lane: (intent) => ({ name: intent.desktop, atOnce: 1 }),
      timeLimitMs: TIME_LIMIT_MS,

      // past the limit, so the caller hears that no answer came
      waitMs: TIME_LIMIT_MS + 10_000,
      retry: { kind: 'never' },
      attempt: (intent, context) => runPayAttempt(plan, intent, context),
      probe: async (intent, context) => {
        // The copy may be older than the note.
        if (context.isRestored) {
          return { kind: 'unknown' };
        }

        const started = await context.read((tx) => readStarted(tx, intent.purchaseID));

        return started === null ? { kind: 'missing' } : { kind: 'unknown' };
      },

      // The probe reads nixie's own note, which needs no time to show.
      settlesWithinMs: 0,
      whenUnknown: 'fail',
      record: async (tx, intent, outcome) => {
        const sent = outcome.kind === 'done' ? outcome.sent : null;
        const mayHavePaid = outcome.kind === 'done' || outcome.mayHaveGone === true;

        if (sent === null || sent.kind === 'unsent') {
          // Keep the item only when a purchase could have gone through.
          await (sent === null && mayHavePaid
            ? writeUnconfirmedEnd(tx, plan, intent)
            : tx.dropWords({ type: ITEM_SUBJECT_TYPE, id: intent.itemID }));

          return sent?.refusal;
        }

        const item = { type: ITEM_SUBJECT_TYPE, id: intent.itemID };

        if (sent.kind === 'unconfirmed' && sent.page !== null && !(await tx.readIsErased(item))) {
          await plan.files.save(tx.wired, sent.page, {
            madeWith: item,
            isListed: false,
          });
        }

        await writePurchased(tx, intent, sent.kind);

        return done(buildPayOutput(intent, sent, plan.ownerName));
      },
    },
  });
}

function buildIntent<View extends CheckoutView>(
  tx: Pick<WalletApplyTx<PayIntent>, 'action' | 'newSubject'>,
  input: PayInput,
  target: PayTarget<View>,
  itemID: string,
): PayIntent {
  const total = target.view.total;

  return {
    purchaseID: tx.newSubject(PURCHASE_SUBJECT_TYPE).id,
    itemID,
    actionID: tx.action.id,
    threadID: findAskingThread(tx.action.cause),
    viewID: input.viewID,
    submit: input.submit,
    ...(input.card === undefined ? {} : { card: input.card }),
    amount: input.amount,
    entryID: target.card.entry.id,
    version: target.card.version,
    desktop: target.view.desktop,
    shop: target.shop,
    amountMicros: target.charge.amountMicros,
    pageTotalMicros: total === null ? null : Math.round(Number(total.amount) * MICROS),
    chargedMicros: target.charge.chargedMicros,
    rate: target.charge.rate,
    repeats: input.repeats ?? null,
    allowedBy: tx.action.approvedBy === null ? 'rule' : 'approval',
    startedSeq: tx.action.startedSeq,
  };
}
