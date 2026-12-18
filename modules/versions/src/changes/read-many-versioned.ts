import type { PayloadOpened } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { readFlagNames } from '../tables/read-flag-names.ts';
import { readItemRowsByID } from '../tables/read-item-rows-by-id.ts';
import { readPickedVersionRows, toVersionKey } from '../tables/read-picked-version-rows.ts';
import type { PickedVersion } from '../tables/read-picked-version-rows.ts';
import type { VersionsContext, VersionsReader } from '../tx/types.ts';
import type { ItemRead, ItemRow, VersionRow } from '../types.ts';

// version null reads the item's current version.
export interface VersionToRead {
  readonly itemID: string;
  readonly version: number | null;
}

// Opens one version's body for each item given, in that order, in a few statements for the whole
// batch. Damage is a result, never read as forgotten. Each payload opened counts as a read, so it
// opens one for each time an item is given, and none for a version whose row already answers.
export async function readManyVersioned<Body>(
  reader: VersionsReader,
  context: VersionsContext<Body>,
  wanted: readonly VersionToRead[],
): Promise<readonly ItemRead<Body>[]> {
  const itemRows = await readItemRowsByID(
    reader.db,
    context.names,
    wanted.map((want) => want.itemID),
  );

  const items = wanted.map((want) => pickItemStep(want, itemRows.get(want.itemID)));

  const versionRows = await readPickedVersionRows(
    reader.db,
    context.names,
    items.flatMap((step) => (step.kind === 'listed' ? [step.picked] : [])),
  );

  const versions = items.map((step) =>
    step.kind === 'listed'
      ? pickVersionStep(step.row, versionRows.get(toVersionKey(step.picked)))
      : step,
  );

  const eventIDs = versions.flatMap((step) =>
    step.kind === 'sealed' ? [step.versionRow.event_id] : [],
  );

  const payloads = await reader.readPayloads(eventIDs);

  const bodies = versions.map((step) =>
    step.kind === 'sealed'
      ? parseBody(context, step, payloads.get(step.versionRow.event_id))
      : step,
  );

  const flags = await readFlagNames(
    reader.db,
    context.names,
    bodies.flatMap((step) => (step.kind === 'opened' ? [step.row.item_id] : [])),
  );

  return bodies.map((step) =>
    step.kind === 'opened'
      ? buildFoundItem(context, step, flags.get(step.row.item_id) ?? [])
      : step.read,
  );
}

// The read is known, so nothing more of the item is read.
interface Settled {
  readonly kind: 'settled';
  readonly read: ItemRead<never>;
}

interface Listed {
  readonly kind: 'listed';
  readonly row: ItemRow;
  readonly picked: PickedVersion;
}

function pickItemStep(want: VersionToRead, row: ItemRow | undefined): Settled | Listed {
  if (row === undefined) {
    return { kind: 'settled', read: { kind: 'missing' } };
  }

  if (row.is_forgotten === 1) {
    return { kind: 'settled', read: { kind: 'forgotten' } };
  }

  const picked = { itemID: want.itemID, version: want.version ?? row.version };

  return { kind: 'listed', row, picked };
}

interface Sealed {
  readonly kind: 'sealed';
  readonly row: ItemRow;
  readonly versionRow: VersionRow;
}

function pickVersionStep(row: ItemRow, versionRow: VersionRow | undefined): Settled | Sealed {
  if (versionRow === undefined) {
    return { kind: 'settled', read: { kind: 'missing' } };
  }

  if (versionRow.is_erased === 1) {
    return { kind: 'settled', read: { kind: 'forgotten' } };
  }

  return { kind: 'sealed', row, versionRow };
}

interface Opened<Body> {
  readonly kind: 'opened';
  readonly row: ItemRow;
  readonly versionRow: VersionRow;
  readonly body: Body;
}

function parseBody<Body>(
  context: VersionsContext<Body>,
  sealed: Sealed,
  opened: PayloadOpened | undefined,
): Settled | Opened<Body> {
  const eventID = sealed.versionRow.event_id;

  invariant(opened !== undefined, 'a batch holds an entry for each ID it was given');

  if (opened.kind === 'erased') {
    return { kind: 'settled', read: { kind: 'forgotten' } };
  }

  if (opened.kind === 'damaged') {
    return { kind: 'settled', read: { kind: 'damaged', eventID, detail: opened.detail } };
  }

  const parsed = context.body.safeParse(opened.payload['body']);

  if (!parsed.success) {
    const detail = `the body does not match its schema: ${parsed.error.message}`;

    return { kind: 'settled', read: { kind: 'damaged', eventID, detail } };
  }

  return { kind: 'opened', row: sealed.row, versionRow: sealed.versionRow, body: parsed.data };
}

function buildFoundItem<Body>(
  context: VersionsContext<Body>,
  opened: Opened<Body>,
  flags: readonly string[],
): ItemRead<Body> {
  const row = opened.row;
  const versionRow = opened.versionRow;

  return {
    kind: 'found',
    item: {
      item: { type: context.subjectType, id: row.item_id },
      shortID: row.short_id,
      version: versionRow.version,
      firstVersion: row.first_version,
      state: row.is_retired === 1 ? 'retired' : 'active',
      flags,
      atMs: versionRow.at_ms,
      actorID: versionRow.actor_id,
      eventID: versionRow.event_id,
      body: opened.body,
    },
  };
}
