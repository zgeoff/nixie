import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { toTableWriter } from '../tables/to-table-writer.ts';
import { parseSecretClear } from './parse-secret-clear.ts';
import type { SecretAuditRow, SecretRow, SecretTableNames, TableShape } from './types.ts';

// Keeps the event that holds each secret's current value, and one audit line per change. Reads only
// envelopes, so a rebuild gives the same rows. Erasing the current value's event forgets the secret,
// live and on rebuild alike.
export function buildSecretsProjection<Tables extends TableShape<Tables>>(
  type: string,
  kind: string,
  names: SecretTableNames,
): Projection<Tables> {
  return {
    name: `${type}-secrets`,
    version: '1',
    kinds: [kind],

    reset: async (db) => {
      await toTableWriter<SecretRow>(db).deleteFrom(names.current).execute();
      await toTableWriter<SecretAuditRow>(db).deleteFrom(names.audit).execute();
    },

    apply: async (db, event) => {
      const clear = parseSecretClear(event.clear, event.eventID);

      const row = {
        ref: clear.ref,
        subject_id: event.subject.id,
        version: clear.version,
        event_id: event.eventID,
        seq: event.seq,
      };

      await toTableWriter<SecretRow>(db)
        .insertInto(names.current)
        .values(row)
        .onConflict((conflict) => conflict.column('ref').doUpdateSet(row))
        .execute();

      await writeAuditRow(db, names, event);
    },

    forget: async (db, envelope) => {
      const clear = parseSecretClear(envelope.clear, envelope.eventID);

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
  const clear = parseSecretClear(envelope.clear, envelope.eventID);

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
