import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { pickGrantable } from '../propose/pick-grantable.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { collectWiderPlaces } from './collect-wider-places.ts';
import {
  GRANT_OFFERED_KIND,
  GRANT_OFFER_CLOSED_KIND,
  GRANT_OPERATION,
  restoredGrantSchema,
} from './constants.ts';
import type { Grants, GrantsDeps } from './create-grants.ts';
import { toOfferSubject } from './to-offer-subject.ts';
import type { Grant, GrantProposal, RestoredFields } from './types.ts';

export interface GrantOffers {
  // Null when no card is due, because the subject was given no tool by name, runs only once, or may do
  // all of it already.
  readonly writeOffer: (
    tx: WriteTx<RulesScope>,
    subject: SubjectRef,
    grant: Grant,

    // The card names what led to the offer. Before widening a grant, probe coverage of the
    // whole current grant and clear any restriction on a restored offer. A refresh keeps it.
    ...args: [cause?: readonly SubjectRef[], probeCoverage?: boolean]
  ) => Promise<GrantProposal | null>;

  readonly writeRestoredOffer: (
    tx: WriteTx<RulesScope>,
    subject: SubjectRef,
    grant: Grant,
    restored: readonly RestoredFields[],
  ) => Promise<void>;

  // Ends what is due for the subject, and closes its card.
  readonly writeOffersClosed: (tx: WriteTx<RulesScope>, subject: SubjectRef) => Promise<void>;
}

interface Offer {
  readonly cause: readonly SubjectRef[];
  readonly restored?: readonly RestoredFields[];
}

// The card for a subject's rules, from the commit that offers it until the card is open. A later offer
// for the same subject takes the place of the one before it, open card included.
export function createGrantOffers(
  deps: Pick<Grants, 'readProposal'> & Pick<GrantsDeps, 'readEffects' | 'consent'>,
): GrantOffers {
  const writeOffer = async (
    tx: WriteTx<RulesScope>,
    subject: SubjectRef,
    current: Grant,
    ...[offer, probeCoverage = false]: [offer: Offer, probeCoverage?: boolean]
  ) => {
    const previous = await writeOffersClosed(tx, subject, !probeCoverage);

    const restored = previous === null ? offer.restored : undefined;
    const restriction = previous?.restored;
    let grant: Grant = current;

    if (restored !== undefined) {
      grant = readRestoredGrant(current, restored, deps.consent, (operation) =>
        deps.readEffects(tx.wired, operation),
      );
    } else if (restriction !== undefined) {
      grant = {
        ...current,
        operations: current.operations.filter((operation) =>
          restriction.operations.includes(tx.fingerprint(operation)),
        ),
        places: current.places.filter((place) =>
          restriction.places.includes(tx.fingerprint(place)),
        ),
      };
    }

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
        cause: offer.cause.map((one) => ({ type: one.type, id: one.id })),
        ...(restored === undefined && restriction === undefined
          ? {}
          : {
              restored: {
                operations: grant.operations.map((operation) => tx.fingerprint(operation)),
                places: grant.places.map((place) => tx.fingerprint(place)),
              },
            }),
      },
    });

    return proposal;
  };

  return {
    writeOffer: (tx, subject, grant, ...[cause = [], probeCoverage]) =>
      writeOffer(tx, subject, grant, { cause }, probeCoverage),
    writeRestoredOffer: async (tx, subject, grant, restored) => {
      await writeOffer(tx, subject, grant, { cause: [subject], restored });
    },
    writeOffersClosed: async (tx, subject) => {
      await writeOffersClosed(tx, subject, false);
    },
  };
}

async function writeOffersClosed(
  tx: WriteTx<RulesScope>,
  subject: SubjectRef,
  keepRestriction: boolean,
) {
  const due = await tx.db
    .selectFrom('rules_grant_offers')
    .select(['offer_id', 'cause'])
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

  const card = toOfferSubject(subject);
  const previous = keepRestriction ? await readPreviousOffer(tx, card, due[0]) : null;

  await tx.withdrawQuestions(card);

  return previous;
}

const offerSchema = z.object({ restored: restoredGrantSchema.optional() });

async function readPreviousOffer(
  tx: WriteTx<RulesScope>,
  card: SubjectRef,
  due: { readonly cause: string } | undefined,
) {
  if (due !== undefined) {
    return offerSchema.parse(JSON.parse(due.cause));
  }

  const questions = await tx.readOpenQuestions({ uses: card });

  const question = questions.find((one) => one.operation === GRANT_OPERATION);

  if (question === undefined) {
    return null;
  }

  const description = question.description;
  const basis = description.kind === 'drawn' ? description.value.basis : undefined;

  return basis === undefined
    ? { restored: { operations: [], places: [] } }
    : offerSchema.parse(JSON.parse(basis));
}

function readRestoredGrant(
  grant: Grant,
  restored: readonly RestoredFields[],
  consent: GrantsDeps['consent'],
  readEffects: (operation: string) => readonly string[],
): Grant {
  const wider = new Set(collectWiderPlaces(grant.places, collectPlaces(restored)));

  const places = grant.places.filter((place) => !wider.has(place));

  return {
    ...grant,
    operations: grant.operations.filter((operation) => {
      const kept = pickGrantable(consent, places.length > 0, {
        operation,
        effects: readEffects(operation),
      });

      if (kept === null) {
        return false;
      }

      const matching = restored.filter(
        (fields) =>
          fields.operations.includes(operation) &&
          kept.effects.every((effect) => fields.effects?.includes(effect) === true),
      );

      return (
        matching.length > 0 && collectWiderPlaces(places, collectPlaces(matching)).length === 0
      );
    }),
    places,
  };
}

function collectPlaces(restored: readonly RestoredFields[]): string[] {
  return restored.flatMap((fields) => {
    const destinations = fields.impact?.destinations;

    return destinations === undefined || destinations === 'none'
      ? []
      : destinations.flatMap((entry) =>
          entry.in === undefined ? [entry.kind] : entry.in.map((id) => `${entry.kind} ${id}`),
        );
  });
}
