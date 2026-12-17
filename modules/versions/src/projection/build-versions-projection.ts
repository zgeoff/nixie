import type { EventEnvelope, JsonObject, Projection } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { VERSIONS_CLEAR_KEY } from '../constants.ts';
import type {
  ChangeRow,
  FlagRow,
  ItemRow,
  ProjectedEvent,
  TableNames,
  TableShape,
  VersionRow,
} from '../types.ts';
import { parseVersionsClear } from './parse-versions-clear.ts';
import type { VersionsClear } from './parse-versions-clear.ts';
import { toTableWriter } from './to-table-writer.ts';

// Reads only the envelope, never the clock or a payload, so a rebuild gives the same rows. apply
// sees only present events; an erased one reaches forget alone. An item is forgotten while the
// event that holds its current version is erased.
export function buildVersionsProjection<Tables extends TableShape<Tables>>(
  type: string,
  kinds: readonly `${string}.${string}`[],
  names: TableNames,
): Projection<Tables> {
  return {
    name: `${type}-versions`,
    version: '1',
    kinds,

    reset: async (db) => {
      for (const table of [names.items, names.versions, names.changes, names.flags]) {
        await toTableWriter<ItemRow>(db).deleteFrom(table).execute();
      }
    },

    apply: async (db, event) => {
      await applyVersionsEvent(db, names, event);
    },

    forget: async (db, envelope) => {
      await forgetVersionsEvent(db, names, envelope);
    },
  };
}

async function applyVersionsEvent(
  db: object,
  names: TableNames,
  event: ProjectedEvent,
): Promise<void> {
  const clear = parseVersionsClear(event.clear, event.eventID);
  const itemID = event.subject.id;
  const items = toTableWriter<ItemRow>(db);

  await match(clear.change)
    .with('write', async () => {
      invariant(event.shortID !== null, () => `versions write ${event.eventID} lacks its short ID`);

      await items
        .insertInto(names.items)
        .values({
          item_id: itemID,
          short_id: event.shortID,
          version: clear.version,
          first_version: clear.version,
          event_id: event.eventID,
          is_retired: 0,
          is_forgotten: 0,
          created_at_ms: event.atMs,
          changed_at_ms: event.atMs,
        })
        .execute();

      await writeVersionRow(db, names, event, clear.version);
      await writeStartFlags(db, names, itemID, clear.flags ?? []);
    })
    .with('edit', async () => {
      await items
        .updateTable(names.items)
        .set({
          version: clear.version,
          event_id: event.eventID,
          is_forgotten: 0,
          changed_at_ms: event.atMs,
        })
        .where('item_id', '=', itemID)
        .execute();

      await writeVersionRow(db, names, event, clear.version);
    })
    .with('retire', 'restore', async (change) => {
      await items
        .updateTable(names.items)
        .set({ is_retired: change === 'retire' ? 1 : 0, changed_at_ms: event.atMs })
        .where('item_id', '=', itemID)
        .execute();
    })
    .with('flag', async () => {
      await writeFlag(db, names, event, clear);
    })
    .exhaustive();

  await toTableWriter<ChangeRow>(db)
    .insertInto(names.changes)
    .values({
      change_id: event.eventID,
      item_id: itemID,
      seq: event.seq,
      kind: clear.change,
      version: clear.version,
      flag: clear.flag ?? null,
      is_on: clear.on === undefined ? null : Number(clear.on),
      undoes: clear.undoes ?? null,
      at_ms: event.atMs,
      actor_id: event.actorID,
    })
    .execute();
}

async function writeVersionRow(
  db: object,
  names: TableNames,
  event: ProjectedEvent,
  version: number,
): Promise<void> {
  await toTableWriter<VersionRow>(db)
    .insertInto(names.versions)
    .values({
      item_id: event.subject.id,
      version,
      event_id: event.eventID,
      at_ms: event.atMs,
      actor_id: event.actorID,
      is_erased: 0,
      references_json: JSON.stringify(event.references),
      clear_json: JSON.stringify(omitVersionsClear(event.clear)),
    })
    .execute();
}

// The feature's own clear fields, without the helpers' facts.
function omitVersionsClear(clear: JsonObject): JsonObject {
  const { [VERSIONS_CLEAR_KEY]: _helpers, ...featureClear } = clear;

  return featureClear;
}

async function writeStartFlags(
  db: object,
  names: TableNames,
  itemID: string,
  flags: readonly string[],
): Promise<void> {
  if (flags.length === 0) {
    return;
  }

  await toTableWriter<FlagRow>(db)
    .insertInto(names.flags)
    .values(flags.map((flag) => ({ item_id: itemID, flag })))
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

async function writeFlag(
  db: object,
  names: TableNames,
  event: ProjectedEvent,
  clear: VersionsClear,
): Promise<void> {
  const flag = clear.flag;

  invariant(flag !== undefined && clear.on !== undefined, 'a versions flag event names its flag');

  const flags = toTableWriter<FlagRow>(db);

  await (clear.on
    ? flags
        .insertInto(names.flags)
        .values({ item_id: event.subject.id, flag })
        .onConflict((conflict) => conflict.doNothing())
        .execute()
    : flags
        .deleteFrom(names.flags)
        .where('item_id', '=', event.subject.id)
        .where('flag', '=', flag)
        .execute());

  await toTableWriter<ItemRow>(db)
    .updateTable(names.items)
    .set({ changed_at_ms: event.atMs })
    .where('item_id', '=', event.subject.id)
    .execute();
}

// Leaves what apply then forget would leave. A rebuild meets an erased event only here, with no row
// for it yet, so its facts come from clear. Erasing a version's event keeps its row in the history,
// marked forgotten, and erasing the event of the current version forgets the item.
async function forgetVersionsEvent(
  db: object,
  names: TableNames,
  envelope: EventEnvelope,
): Promise<void> {
  const clear = parseVersionsClear(envelope.clear, envelope.eventID);

  const applied = await toTableWriter<ChangeRow>(db)
    .selectFrom(names.changes)
    .select('change_id')
    .where('change_id', '=', envelope.eventID)
    .executeTakeFirst();

  if (applied === undefined) {
    await applyVersionsEvent(db, names, { ...envelope, data: {} });
  }

  if (clear.change !== 'write' && clear.change !== 'edit') {
    return;
  }

  await toTableWriter<VersionRow>(db)
    .updateTable(names.versions)
    .set({ is_erased: 1 })
    .where('event_id', '=', envelope.eventID)
    .execute();

  await toTableWriter<ItemRow>(db)
    .updateTable(names.items)
    .set({ is_forgotten: 1 })
    .where('item_id', '=', envelope.subject.id)
    .where('event_id', '=', envelope.eventID)
    .execute();
}
