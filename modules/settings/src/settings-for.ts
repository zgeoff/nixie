import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readSettings } from './changes/read-settings.ts';
import type { SettingsContext } from './changes/read-settings.ts';
import { writeSettingsChange } from './changes/write-settings-change.ts';
import { buildSettingsProjection } from './projection/build-settings-projection.ts';
import { buildSettingsMigration } from './schema/build-settings-migration.ts';
import { toTableReader } from './tables/to-table-reader.ts';
import type { AuditRow, Settings, SettingsSpec, SettingsTables, TableShape } from './types.ts';

type TablesCheck<Tables, Owner extends string, Type extends string> =
  Tables extends SettingsTables<Owner, Type>
    ? unknown
    : {
        readonly missingTables: `add SettingsTables<'${Owner}', '${Type}'> to the feature's tables`;
      };

export type SettingsFactory<Tables extends TableShape<Tables>> = <
  const Owner extends string,
  const Type extends string,
  Schema extends z.ZodObject,
>(
  spec: SettingsSpec<Owner, Type, Schema> & TablesCheck<Tables, Owner, Type>,
) => Settings<Owner, Type, Tables, z.output<Schema>>;

// A feature declares its settings once, curried on its own tables like defineFeature, and spreads
// the migrations and projection into its own definition. The feature wraps change in its own
// operation, so the wording the assistant reads stays with the feature.
export function settingsFor<Tables extends TableShape<Tables>>(): SettingsFactory<Tables> {
  return (spec) => {
    const defaults = spec.schema.safeParse(spec.defaults);

    invariant(defaults.success, `the ${spec.owner} settings defaults fit their schema`);

    invariant(
      isJsonRoundTrip(spec.schema, defaults.data),
      `the ${spec.owner} settings schema reads back what it writes, as plain JSON`,
    );

    // Built once, so a schema that can't take a partial patch, such as one with a check across
    // fields, fails where the feature declares it instead of at its first change.
    const patchSchema: z.ZodType<Readonly<Record<string, unknown>>> = spec.schema
      .partial()
      .strict();

    const names = {
      values: `${spec.owner}_${spec.type}_values`,
      audit: `${spec.owner}_${spec.type}_audit`,
    };

    const context = {
      subjectType: `${spec.owner}.${spec.type}`,
      kind: `${spec.owner}.${spec.type}-changed`,
      names,
      schema: spec.schema,
      patchSchema,
      defaults: spec.defaults,
    } satisfies SettingsContext<typeof spec.owner, typeof spec.type, typeof spec.schema>;

    return {
      subjectType: context.subjectType,
      migrations: [buildSettingsMigration(spec.type, names)],
      projection: buildSettingsProjection<Tables>(spec.type, context.kind, names),
      read: (tx) => readSettings(tx, context),
      change: (tx, patch, options = {}) => writeSettingsChange(tx, context, patch, options),
      audit: async (tx) => {
        const rows = await toTableReader<AuditRow>(tx.db)
          .selectFrom(names.audit)
          .selectAll()
          .orderBy('version')
          .execute();

        return rows.map((row) => ({
          version: row.version,
          atMs: row.at_ms,
          actorID: row.actor_id,
          keys: parseKeys(row.keys_json),
        }));
      },
    };
  };
}

// Whether a value the schema gave is plain JSON and parses again to the same value, as a stored
// value does when it is read back.
function isJsonRoundTrip(schema: z.ZodObject, value: unknown): boolean {
  const json = z.json().safeParse(value);

  if (!json.success) {
    return false;
  }

  const again = schema.safeParse(structuredClone(json.data));

  return again.success && JSON.stringify(again.data) === JSON.stringify(json.data);
}

function parseKeys(text: string): readonly string[] {
  const parsed: unknown = JSON.parse(text);

  invariant(
    Array.isArray(parsed) && parsed.every((key) => typeof key === 'string'),
    'an audit line lists its keys',
  );

  return parsed;
}
