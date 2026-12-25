import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { PROVIDER_KINDS } from '../constants.ts';
import type { ModelsTables, ProviderRow } from '../types.ts';
import { parseProviderClear } from './parse-provider-clear.ts';

const NO_CAP = { capped_at_ms: null, capped_model: null, capped_by: null } as const;

// A provider's row holds no words of the user, so a forget leaves it.
export const PROVIDERS_PROJECTION: Projection<ModelsTables> = {
  name: 'providers',
  version: 3,
  kinds: Object.values(PROVIDER_KINDS),
  reset: async (db) => {
    await db.deleteFrom('models_providers').execute();
  },
  apply: async (db, event) => {
    const parsed = parseProviderClear(event.kind, event.clear);

    const change = match(parsed)
      .returnType<Partial<ProviderRow>>()
      .with({ kind: PROVIDER_KINDS.connected }, (connected) => ({
        is_connected: 1,
        connected_seq: event.seq,
        action_id: connected.clear.actionID,
        connected_by: connected.clear.by,
        last_day: connected.clear.lastDay ?? null,
        origin: connected.clear.origin ?? null,
        fingerprint: connected.clear.fingerprint,
        refused_at_ms: null,
        ...NO_CAP,
        account_event_id: event.eventID,
        connected_at_ms: event.atMs,
      }))
      .with({ kind: PROVIDER_KINDS.keyRefused }, (refused) => ({
        refused_at_ms: refused.clear.atMs,
      }))

      // Who connected it stays, so the deployment's key never comes back over the user's choice.
      .with({ kind: PROVIDER_KINDS.disconnected }, () => ({
        is_connected: 0,
        action_id: null,
        last_day: null,
        origin: null,
        fingerprint: null,
        refused_at_ms: null,
        ...NO_CAP,
        account_event_id: null,
      }))
      .with({ kind: PROVIDER_KINDS.capReached }, (reached) => ({
        capped_at_ms: reached.clear.atMs,
        capped_model: reached.clear.model,
        capped_by: reached.clear.by,
      }))
      .with({ kind: PROVIDER_KINDS.capEnded }, () => NO_CAP)
      .with({ kind: PROVIDER_KINDS.keyTaken }, (taken) => ({ taken_digest: taken.clear.digest }))
      .exhaustive();

    await writeRow(db, event, parsed.clear.provider, change);
  },
  forget: () => Promise.resolve(),
};

async function writeRow(
  db: Transaction<ModelsTables>,
  event: EventEnvelope,
  provider: string,
  change: Partial<ProviderRow>,
): Promise<void> {
  await db
    .insertInto('models_providers')
    .values({
      provider,
      subject_id: event.subject.id,
      is_connected: 0,
      connected_seq: null,
      action_id: null,
      connected_by: null,
      last_day: null,
      origin: null,
      fingerprint: null,
      refused_at_ms: null,
      ...NO_CAP,
      taken_digest: null,
      account_event_id: null,
      connected_at_ms: null,
      ...change,
    })
    .onConflict((conflict) => conflict.column('provider').doUpdateSet(change))
    .execute();
}
