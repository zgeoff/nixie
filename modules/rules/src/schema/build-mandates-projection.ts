import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { MANDATE_ENDED_KIND, MANDATE_OPENED_KIND } from '../mandate/constants.ts';
import { parseMandateClear } from './parse-mandate-clear.ts';
import { parseMandateEndedClear } from './parse-mandate-ended-clear.ts';
import type { RulesTables } from './rules-tables.ts';

// Reads only the envelope, so a forget leaves each mandate with its rules and its end.
export function buildMandatesProjection(): Projection<RulesTables> {
  return {
    name: 'rule-mandates',
    version: 1,
    kinds: [MANDATE_OPENED_KIND, MANDATE_ENDED_KIND],
    reset: async (db) => {
      await db.deleteFrom('rules_mandates').execute();
    },
    apply: writeRow,
    forget: writeRow,
  };
}

type ProjectionDB = Parameters<Projection<RulesTables>['forget']>[0];

async function writeRow(db: ProjectionDB, event: EventEnvelope): Promise<void> {
  if (event.kind === MANDATE_OPENED_KIND) {
    const clear = parseMandateClear(event.clear);

    await db
      .insertInto('rules_mandates')
      .values({
        mandate_id: event.subject.id,
        short_id: event.shortID ?? event.subject.id,
        action_id: clear.actionID,
        expires_at_ms: clear.expiresAtMs,
        rule_ids: JSON.stringify(clear.ruleIDs),
        ended: null,
      })
      .onConflict((conflict) => conflict.doNothing())
      .execute();

    return;
  }

  await db
    .updateTable('rules_mandates')
    .set({ ended: parseMandateEndedClear(event.clear).ended })
    .where('mandate_id', '=', event.subject.id)
    .execute();
}
