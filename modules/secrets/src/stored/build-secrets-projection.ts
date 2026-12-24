import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { toTableWriter } from '../tables/to-table-writer.ts';
import { parseRenewalClear } from './parse-renewal-clear.ts';
import { parseSecretClear } from './parse-secret-clear.ts';
import type {
  SecretAuditRow,
  SecretKinds,
  SecretRow,
  SecretTableNames,
  TableShape,
} from './types.ts';

// Keeps the event that holds each secret's current value, and one audit line per change. Reads only
// envelopes, so a rebuild gives the same rows. Erasing the current value's event forgets the secret,
// live and on rebuild alike.
export function buildSecretsProjection<Tables extends TableShape<Tables>>(
  type: string,
  kinds: SecretKinds,
  names: SecretTableNames,
): Projection<Tables> {
  return {
    name: `${type}-secrets`,
    version: 3,
    kinds: [kinds.stored, kinds.renewal],

    reset: async (db) => {
      await toTableWriter<SecretRow>(db).deleteFrom(names.current).execute();
      await toTableWriter<SecretAuditRow>(db).deleteFrom(names.audit).execute();
    },

    apply: async (db, event) => {
      if (event.kind === kinds.renewal) {
        const renewal = parseRenewalClear(event.kind, event.clear);

        // Only a token from the provider settles a mark with neither flag.
        const isRenewed = !renewal.isUnsure && !renewal.isEnded;

        await toTableWriter<SecretRow>(db)
          .updateTable(names.current)
          .set({
            is_unsure: renewal.isUnsure ? 1 : 0,
            is_ended: renewal.isEnded ? 1 : 0,
            ...(isRenewed ? { renewed_at_ms: event.atMs } : {}),
          })
          .where('ref', '=', renewal.ref)
          .where('version', '=', renewal.version)
          .execute();

        return;
      }

      const clear = parseSecretClear(event.kind, event.clear);

      const row = {
        ref: clear.ref,
        subject_id: event.subject.id,
        version: clear.version,
        event_id: event.eventID,
        seq: event.seq,
        is_unsure: clear.isUnsure === true ? 1 : 0,
        is_ended: 0,
        renewed_at_ms: event.atMs,
        lock_id: clear.lockID ?? null,
      };

      await toTableWriter<SecretRow>(db)
        .insertInto(names.current)
        .values(row)
        .onConflict((conflict) => conflict.column('ref').doUpdateSet(row))
        .execute();

      await writeAuditRow(db, names, event);
    },

    forget: async (db, envelope) => {
      // a renewal's event holds nothing but the mark, which goes with the version it was for
      if (envelope.kind === kinds.renewal) {
        return;
      }

      const clear = parseSecretClear(envelope.kind, envelope.clear);

      const applied = await toTableWriter<SecretAuditRow>(db)
        .selectFrom(names.audit)
        .select('event_id')
        .where('event_id', '=', envelope.eventID)
        .executeTakeFirst();

      if (applied === undefined) {
        await writeAuditRow(db, names, envelope);
      }

      await toTableWriter<SecretRow>(db)
        .deleteFrom(names.current)
        .where('ref', '=', clear.ref)
        .where('seq', '<=', envelope.seq)
        .execute();
    },
  };
}

async function writeAuditRow(
  db: object,
  names: SecretTableNames,
  envelope: EventEnvelope,
): Promise<void> {
  const clear = parseSecretClear(envelope.kind, envelope.clear);

  await toTableWriter<SecretAuditRow>(db)
    .insertInto(names.audit)
    .values({
      event_id: envelope.eventID,
      ref: clear.ref,
      subject_id: envelope.subject.id,
      version: clear.version,
      change: clear.change,
      at_ms: envelope.atMs,
      actor_id: envelope.actorID,
    })
    .execute();
}
