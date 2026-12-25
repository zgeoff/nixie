import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import type { RulesScope } from '../schema/rules-tables.ts';
import { GRANT_OFFERED_KIND, GRANT_OFFER_CLOSED_KIND } from './constants.ts';
import type { Grants } from './create-grants.ts';
import { toOfferSubject } from './to-offer-subject.ts';
import type { Grant, GrantProposal } from './types.ts';

export interface GrantOffers {
  // Null when no card is due, because the subject was given no tool by name, runs only once, or may do
  // all of it already.
  readonly writeOffer: (
    tx: WriteTx<RulesScope>,
    subject: SubjectRef,
    grant: Grant,

    // what led to the offer, which its card names; left out, nothing did
    cause?: readonly SubjectRef[],
  ) => Promise<GrantProposal | null>;

  // Ends what is due for the subject, and closes its card.
  readonly writeOffersClosed: (tx: WriteTx<RulesScope>, subject: SubjectRef) => Promise<void>;
}

// The card for a subject's rules, from the commit that offers it until the card is open. A later offer
// for the same subject takes the place of the one before it, open card included.
export function createGrantOffers(deps: Pick<Grants, 'readProposal'>): GrantOffers {
  return {
    writeOffersClosed,
    writeOffer: async (tx, subject, grant, cause = []) => {
      await writeOffersClosed(tx, subject);

      if (!grant.runsAgain || grant.operations.length === 0) {
        return null;
      }

      const proposal = await deps.readProposal(tx, subject, grant);

      if (proposal.changes.length === 0) {
        return null;
      }

      await tx.append({
        kind: GRANT_OFFERED_KIND,
        subject: tx.newSubject('rules.grant-offer'),
        clear: {
          subjectType: subject.type,
          subjectID: subject.id,
          cause: cause.map((one) => ({ type: one.type, id: one.id })),
        },
      });

      return proposal;
    },
  };
}

async function writeOffersClosed(tx: WriteTx<RulesScope>, subject: SubjectRef): Promise<void> {
  const due = await tx.db
    .selectFrom('rules_grant_offers')
    .select('offer_id')
    .where('subject_type', '=', subject.type)
    .where('subject_id', '=', subject.id)
    .execute();

  for (const row of due) {
    await tx.append({
      kind: GRANT_OFFER_CLOSED_KIND,
      subject: { type: 'rules.grant-offer', id: row.offer_id },
      clear: {},
    });
  }

  await tx.withdrawQuestions(toOfferSubject(subject));
}
