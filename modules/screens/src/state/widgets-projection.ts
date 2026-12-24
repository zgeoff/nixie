import { parseStored } from '@heynixie/kernel';
import type { EventEnvelope, Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { INSTANCE_KINDS, INSTANCE_TYPE, PUBLISHED_KIND, WIDGET_KIND_PREFIX } from '../constants.ts';
import { instanceClear, publishedClear, widgetVersionClear } from '../events/constants.ts';
import type { ScreensTables } from '../types.ts';

const VERSION_KINDS = [`${WIDGET_KIND_PREFIX}written`, `${WIDGET_KIND_PREFIX}edited`];

// The files that a widget's revisions hold, its published revision, and its instances. Forgetting a
// widget takes the rows of all three.
export const widgetsProjection: Projection<ScreensTables> = {
  name: 'widgets',
  version: 1,
  kinds: [...VERSION_KINDS, PUBLISHED_KIND, ...Object.values(INSTANCE_KINDS)],
  reset: async (db) => {
    await db.deleteFrom('screens_widgets').execute();
    await db.deleteFrom('screens_widget_files').execute();
    await db.deleteFrom('screens_instances').execute();
  },
  apply: (db, event) => writeEvent(db, event),
  forget: async (db, event) => {
    const id = event.subject.id;

    if (event.subject.type === INSTANCE_TYPE) {
      await db.deleteFrom('screens_instances').where('instance_id', '=', id).execute();

      return;
    }

    await db.deleteFrom('screens_widgets').where('widget_id', '=', id).execute();
    await db.deleteFrom('screens_widget_files').where('widget_id', '=', id).execute();
  },
};

async function writeEvent(db: Transaction<ScreensTables>, event: EventEnvelope): Promise<void> {
  const id = event.subject.id;

  if (event.kind === PUBLISHED_KIND) {
    const clear = parseStored(event.kind, publishedClear, event.clear);

    const values = {
      revision: clear.revision,
      event_id: event.eventID,
      action_id: clear.actionID,
      seq: event.seq,
    };

    await db
      .insertInto('screens_widgets')
      .values({ widget_id: id, ...values })
      .onConflict((conflict) => conflict.column('widget_id').doUpdateSet(values))
      .execute();
  } else if (event.kind === INSTANCE_KINDS.changed) {
    const clear = parseStored(event.kind, instanceClear, event.clear);
    const values = { event_id: event.eventID, changed_seq: event.seq };

    await db
      .insertInto('screens_instances')
      .values({ instance_id: id, widget_id: clear.widgetID, is_retired: 0, ...values })
      .onConflict((conflict) => conflict.column('instance_id').doUpdateSet(values))
      .execute();
  } else if (event.subject.type === INSTANCE_TYPE) {
    await db
      .updateTable('screens_instances')
      .set({ is_retired: event.kind === INSTANCE_KINDS.retired ? 1 : 0, changed_seq: event.seq })
      .where('instance_id', '=', id)
      .execute();
  } else {
    const clear = parseStored(event.kind, widgetVersionClear, event.clear);

    for (const file of clear.added) {
      await db
        .insertInto('screens_widget_files')
        .values({
          widget_id: id,
          file_id: file.fileID,
          digest: file.digest,
          bytes: file.bytes,
          is_photo: file.isPhoto ? 1 : 0,
        })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    }
  }
}
