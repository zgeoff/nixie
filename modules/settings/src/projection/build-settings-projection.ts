import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { toTableWriter } from '../tables/to-table-writer.ts';
import type { AuditRow, TableNames, TableShape, ValueRow } from '../types.ts';
import { parseSettingsClear } from './parse-settings-clear.ts';

// Keeps only the event that set each key, so there is no history or undo, and reads only envelopes,
// so a rebuild gives the same rows. Erasing the event that set a key returns the key to its default,
// live and on rebuild alike.
export function buildSettingsProjection<Tables extends TableShape<Tables>>(
  type: string,
  kind: string,
  names: TableNames,
): Projection<Tables> {
  return {
    name: `${type}-settings`,
    version: '1',
    kinds: [kind],

    reset: async (db) => {
      await toTableWriter<ValueRow>(db).deleteFrom(names.values).execute();
      await toTableWriter<AuditRow>(db).deleteFrom(names.audit).execute();
    },

    apply: async (db, event) => {
      const clear = parseSettingsClear(event.clear, event.eventID);

      for (const key of clear.keys) {
        const row = { key, seq: event.seq, event_id: event.eventID };

        await toTableWriter<ValueRow>(db)
          .insertInto(names.values)
          .values(row)
          .onConflict((conflict) => conflict.column('key').doUpdateSet(row))
          .execute();
      }

      await writeAuditRow(db, names, event);
    },

    forget: async (db, envelope) => {
      const clear = parseSettingsClear(envelope.clear, envelope.eventID);

      const applied = await toTableWriter<AuditRow>(db)
        .selectFrom(names.audit)
        .select('event_id')
        .where('event_id', '=', envelope.eventID)
        .executeTakeFirst();

      if (applied === undefined) {
        await writeAuditRow(db, names, envelope);
      }

      await toTableWriter<ValueRow>(db)
        .deleteFrom(names.values)
        .where('key', 'in', clear.keys)
        .where('seq', '<=', envelope.seq)
        .execute();
    },
  };
}

async function writeAuditRow(
  db: object,
  names: TableNames,
  envelope: EventEnvelope,
): Promise<void> {
  const clear = parseSettingsClear(envelope.clear, envelope.eventID);

  await toTableWriter<AuditRow>(db)
    .insertInto(names.audit)
    .values({
      event_id: envelope.eventID,
      subject_id: envelope.subject.id,
      version: clear.version,
      keys_json: JSON.stringify(clear.keys),
      at_ms: envelope.atMs,
      actor_id: envelope.actorID,
    })
    .execute();
}
