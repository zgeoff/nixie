import { readItemHeads } from './changes/read-item-heads.ts';
import { readManyVersioned } from './changes/read-many-versioned.ts';
import { readVersioned } from './changes/read-versioned.ts';
import { writeEdit } from './changes/write-edit.ts';
import { writeItem } from './changes/write-item.ts';
import { writeState } from './changes/write-state.ts';
import { writeUndo } from './changes/write-undo.ts';
import { KIND_SUFFIXES, versionsKey } from './constants.ts';
import { buildVersionsProjection } from './projection/build-versions-projection.ts';
import { buildTableNames } from './schema/build-table-names.ts';
import { buildVersionsSchema } from './schema/build-versions-schema.ts';
import { readChangeRows } from './tables/read-change-rows.ts';
import { readVersionRows } from './tables/read-version-rows.ts';
import { toVersionsReader } from './tx/to-versions-reader.ts';
import { toVersionsWriter } from './tx/to-versions-writer.ts';
import type { VersionsContext } from './tx/types.ts';
import type {
  Change,
  CheckRefusal,
  TableShape,
  VersionedCore,
  VersionedSpec,
  VersionedUndo,
  VersionsScope,
  VersionsTables,
  VersionsWriteTx,
} from './types.ts';

export type TablesCheck<Tables, Owner extends string, Type extends string> =
  Tables extends VersionsTables<Owner, Type>
    ? unknown
    : {
        readonly missingTables: `add VersionsTables<'${Owner}', '${Type}'> to the feature's tables`;
      };

export interface VersionedFactory<Tables extends TableShape<Tables>> {
  <const Owner extends string, const Type extends string, Body, const Flag extends string = never>(
    spec: VersionedSpec<Owner, Type, Tables, Body, Flag, true> & TablesCheck<Tables, Owner, Type>,
  ): VersionedCore<Owner, Type, Tables, Body, Flag> & VersionedUndo<Owner, Type, Tables, Body>;
  <const Owner extends string, const Type extends string, Body, const Flag extends string = never>(
    spec: VersionedSpec<Owner, Type, Tables, Body, Flag, false> & TablesCheck<Tables, Owner, Type>,
  ): VersionedCore<Owner, Type, Tables, Body, Flag>;
}

// A feature declares each versioned item type once, curried on its own tables like defineFeature,
// so the projection and check are typed over them.
export function versioned<Tables extends TableShape<Tables>>(): VersionedFactory<Tables> {
  return buildVersionedType;
}

function buildVersionedType<
  Tables extends TableShape<Tables>,
  Owner extends string,
  Type extends string,
  Body,
  Flag extends string,
>(
  spec: VersionedSpec<Owner, Type, Tables, Body, Flag, true>,
): VersionedCore<Owner, Type, Tables, Body, Flag> & VersionedUndo<Owner, Type, Tables, Body>;

function buildVersionedType<
  Tables extends TableShape<Tables>,
  Owner extends string,
  Type extends string,
  Body,
  Flag extends string,
>(
  spec: VersionedSpec<Owner, Type, Tables, Body, Flag, false>,
): VersionedCore<Owner, Type, Tables, Body, Flag>;

function buildVersionedType<
  Tables extends TableShape<Tables>,
  Owner extends string,
  Type extends string,
  Body,
  Flag extends string,
>(
  spec: VersionedSpec<Owner, Type, Tables, Body, Flag, boolean>,
): VersionedCore<Owner, Type, Tables, Body, Flag> &
  Partial<VersionedUndo<Owner, Type, Tables, Body>> {
  const names = buildTableNames(spec.owner, spec.type);
  const subjectType: `${Owner}.${Type}` = `${spec.owner}.${spec.type}`;
  const context: VersionsContext<Body> = { subjectType, names, body: spec.body };

  const kinds = Object.values(KIND_SUFFIXES).map(
    (suffix): `${string}.${string}` => `${spec.owner}.${spec.type}-${suffix}`,
  );

  const toWriter = (tx: VersionsWriteTx<VersionsScope<Owner, Type, Tables>>) =>
    toVersionsWriter(tx, {
      owner: spec.owner,
      type: spec.type,
      check: (checkTx, change: Change<Body>): Promise<CheckRefusal | null> =>
        spec.check === undefined ? Promise.resolve(null) : spec.check(checkTx, change),
    });

  const core: VersionedCore<Owner, Type, Tables, Body, Flag> = {
    subjectType,
    migrations: [buildVersionsSchema(spec.type, names)],
    projection: buildVersionsProjection<Tables>(spec.type, kinds, names),
    write: (tx, body, options = {}) => writeItem(toWriter(tx), context, { body, options }),
    edit: (tx, item, edit, options = {}) =>
      writeEdit(toWriter(tx), context, { item, edit, options }),
    retire: (tx, item, base, options = {}) =>
      writeState(toWriter(tx), context, { item, base, request: { kind: 'retire' }, options }),
    restore: (tx, item, base, options = {}) =>
      writeState(toWriter(tx), context, { item, base, request: { kind: 'restore' }, options }),
    flag: (tx, item, flag, options = {}) =>
      writeState(toWriter(tx), context, {
        item,
        base: flag.base,
        request: { kind: 'flag', name: flag.name, on: flag.on },
        options,
      }),
    read: (tx, item, version) =>
      readVersioned(toVersionsReader(tx), context, item.id, version ?? null),
    readMany: (tx, items) =>
      readManyVersioned(
        toVersionsReader(tx),
        context,
        items.map((item) => ({ itemID: item.id, version: null })),
      ),
    list: (tx, filter = {}) => readItemHeads(toVersionsReader(tx), context, filter),
    history: async (tx, item) => {
      const rows = await readVersionRows(tx.db, names, item.id);

      return rows.map((row) => ({
        version: row.version,
        eventID: row.event_id,
        atMs: row.at_ms,
        actorID: row.actor_id,
        isForgotten: row.is_erased === 1,
      }));
    },
    changes: async (tx, item) => {
      const rows = await readChangeRows(tx.db, names, item.id);

      return rows.map((row) => ({
        changeID: row.change_id,
        kind: row.kind,
        version: row.version,
        flag: row.flag === null ? null : { name: row.flag, on: row.is_on === 1 },
        undoes: row.undoes,
        atMs: row.at_ms,
        actorID: row.actor_id,
      }));
    },
    [versionsKey]: { spec, names },
  };

  if (!spec.undo) {
    return core;
  }

  const withUndo: VersionedUndo<Owner, Type, Tables, Body> = {
    undo: (tx, changeID, options = {}) => writeUndo(toWriter(tx), context, changeID, options),
  };

  return { ...core, ...withUndo };
}
