import type { Worker, WorkerContext } from '@heynixie/kernel';
import { z } from 'zod';
import { causeSchema } from '../schema/constants.ts';
import type { RulesScope, RulesTables } from '../schema/rules-tables.ts';
import {
  GRANT_OFFERED_KIND,
  GRANT_OFFER_CLOSED_KIND,
  GRANT_OPERATION,
  restoredGrantSchema,
} from './constants.ts';
import { toOfferSubject } from './to-offer-subject.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

// Opens the card of each subject whose rules are due. The operation reads the subject and the rules
// again, so it opens none for a subject that ended or that the rules let run by now.
export function buildOfferWorker(): Worker<RulesScope> {
  return {
    name: 'grant-offers',
    everyMs: DAY_MS,
    wakesOn: { kinds: [GRANT_OFFERED_KIND] },
    work: async (context) => {
      const due = await context.read((tx) =>
        tx.db.selectFrom('rules_grant_offers').selectAll().orderBy('offer_id').execute(),
      );

      for (const offer of due) {
        if (context.closing.aborted) {
          break;
        }

        await runOffer(context, offer);
      }

      return { nextAtMs: null };
    },
  };
}

const offerSchema = z.object({ cause: causeSchema, restored: restoredGrantSchema.optional() });

// The same offer asks once, so a round that nixie stopped in leaves the card to the next.
async function runOffer(
  context: WorkerContext<RulesScope>,
  offer: RulesTables['rules_grant_offers'],
): Promise<void> {
  const subject = { type: offer.subject_type, id: offer.subject_id };
  const details = offerSchema.parse(JSON.parse(offer.cause));

  const input =
    details.restored === undefined ? { subject } : { subject, restored: details.restored };

  const caused = await context.act(GRANT_OPERATION, input, {
    once: offer.offer_id,
    cause: details.cause,
  });

  // What led to the offer was stopped before the card opened. The subject goes on, so nixie asks all
  // the same, under a key of its own because the first one can keep the refusal.
  const result =
    caused.kind === 'revoked'
      ? await context.act(GRANT_OPERATION, input, { once: `${offer.offer_id}:no-cause` })
      : caused;

  if (result.kind === 'stopped') {
    return;
  }

  await context.write(async (tx) => {
    const isDue = await tx.db
      .selectFrom('rules_grant_offers')
      .select('offer_id')
      .where('offer_id', '=', offer.offer_id)
      .executeTakeFirst();

    // The subject changed or ended as the card opened. What is due now has an offer of its own.
    if (isDue === undefined) {
      await tx.withdrawQuestions(toOfferSubject(subject));

      return;
    }

    await tx.append({
      kind: GRANT_OFFER_CLOSED_KIND,
      subject: { type: 'rules.grant-offer', id: offer.offer_id },
      clear: {},
    });
  });
}
