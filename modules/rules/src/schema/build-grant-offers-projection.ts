import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { GRANT_OFFERED_KIND, GRANT_OFFER_CLOSED_KIND } from '../grant/constants.ts';
import { parseGrantOfferedClear } from './parse-grant-offered-clear.ts';
import type { RulesTables } from './rules-tables.ts';

// Holds only the offers that are due. It reads only the envelope, so a forget changes nothing.
export function buildGrantOffersProjection(): Projection<RulesTables> {
  return {
    name: 'rule-grant-offers',
    version: 3,
    kinds: [GRANT_OFFERED_KIND, GRANT_OFFER_CLOSED_KIND],
    reset: async (db) => {
      await db.deleteFrom('rules_grant_offers').execute();
    },
    apply: writeRow,
    forget: (db, event, isReplaying) =>
      isReplaying === true ? writeRow(db, event) : Promise.resolve(),
  };
}

type ProjectionDB = Parameters<Projection<RulesTables>['forget']>[0];

async function writeRow(db: ProjectionDB, event: EventEnvelope): Promise<void> {
  if (event.kind === GRANT_OFFER_CLOSED_KIND) {
    await db.deleteFrom('rules_grant_offers').where('offer_id', '=', event.subject.id).execute();

    return;
  }

  const clear = parseGrantOfferedClear(event.clear);

  await db
    .insertInto('rules_grant_offers')
    .values({
      offer_id: event.subject.id,
      subject_type: clear.subjectType,
      subject_id: clear.subjectID,
      cause: JSON.stringify({ cause: clear.cause, restored: clear.restored }),
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}
