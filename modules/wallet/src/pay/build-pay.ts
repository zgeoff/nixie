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
const ACTION_SUBJECT_TYPE = 'kernel.action';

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
      'paid means that the page came back to the shop with no card field and no check of the bank.',
      `unconfirmed means that the payment may have gone through: never pay again, and ask ${plan.ownerName} to look at the bank's app.`,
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

    // No result holds a part of a card, so it stays when the card goes.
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

      // A refused payment makes no purchase to forget, so a forget of the payment itself takes these
      // words and the kept page.
      const action = { type: ACTION_SUBJECT_TYPE, id: tx.action.id };

      await tx.append({
        kind: ITEM_KINDS.kept,
        subject: item,
        copies: [action],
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

        if (sent === null && mayHavePaid) {
          await writeUnconfirmedEnd(tx, plan, intent);
        }

        const recordSent = async (attempt: PayAttempt) => {
          if (attempt.kind !== 'paid' && attempt.page !== null) {
            await plan.files.save(tx.wired, attempt.page, {
              copies: [
                { type: ITEM_SUBJECT_TYPE, id: intent.itemID },
                { type: ACTION_SUBJECT_TYPE, id: intent.actionID },
              ],
              isListed: false,
            });
          }

          if (attempt.kind === 'unsent') {
            return attempt.refusal;
          }

          await writePurchased(tx, intent, attempt.kind);

          return done(buildPayOutput(intent, attempt, plan.ownerName));
        };

        // With nothing sent, the call ends as the kernel says.
        return sent === null ? undefined : recordSent(sent);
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
    amount: input.amount,
    entryID: target.card.entry.id,
    version: target.card.version,
    desktop: target.view.desktop,
    shop: target.view.host,
    amountMicros: target.charge.amountMicros,
    pageTotalMicros: total === null ? null : Math.round(Number(total.amount) * MICROS),
    chargedMicros: target.charge.chargedMicros,
    rate: target.charge.rate,
    repeats: input.repeats ?? null,
    allowedBy: tx.action.approvedBy === null ? 'rule' : 'approval',
    startedSeq: tx.action.startedSeq,
  };
}
