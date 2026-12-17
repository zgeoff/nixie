import { readFlagNames } from '../tables/read-flag-names.ts';
import { readItemRow } from '../tables/read-item-row.ts';
import { readVersionRow } from '../tables/read-version-row.ts';
import type { VersionsContext, VersionsReader } from '../tx/types.ts';
import type { ItemRead } from '../types.ts';

// Opens one version's body: the current one, or the version named. Damage is a result, never read
// as forgotten.
export async function readVersioned<Body>(
  reader: VersionsReader,
  context: VersionsContext<Body>,
  itemID: string,
  version: number | null,
): Promise<ItemRead<Body>> {
  const row = await readItemRow(reader.db, context.names, itemID);

  if (row === null) {
    return { kind: 'missing' };
  }

  if (row.is_forgotten === 1) {
    return { kind: 'forgotten' };
  }

  const versionRow = await readVersionRow(reader.db, context.names, itemID, version ?? row.version);

  if (versionRow === null) {
    return { kind: 'missing' };
  }

  if (versionRow.is_erased === 1) {
    return { kind: 'forgotten' };
  }

  const opened = await reader.readPayload(versionRow.event_id);

  if (opened.kind === 'erased') {
    return { kind: 'forgotten' };
  }

  if (opened.kind === 'damaged') {
    return { kind: 'damaged', eventID: versionRow.event_id, detail: opened.detail };
  }

  const parsed = context.body.safeParse(opened.payload['body']);

  if (!parsed.success) {
    return {
      kind: 'damaged',
      eventID: versionRow.event_id,
      detail: `the body does not match its schema: ${parsed.error.message}`,
    };
  }

  const flags = await readFlagNames(reader.db, context.names, [itemID]);

  return {
    kind: 'found',
    item: {
      item: { type: context.subjectType, id: itemID },
      shortID: row.short_id,
      version: versionRow.version,
      firstVersion: row.first_version,
      state: row.is_retired === 1 ? 'retired' : 'active',
      flags: flags.get(itemID) ?? [],
      atMs: versionRow.at_ms,
      actorID: versionRow.actor_id,
      eventID: versionRow.event_id,
      body: parsed.data,
    },
  };
}
