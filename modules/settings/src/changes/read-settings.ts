import type { PayloadOpened } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { toTableReader } from '../tables/to-table-reader.ts';
import type {
  AuditRow,
  SettingsRead,
  SettingsReadTx,
  SettingsScope,
  TableNames,
  TableShape,
  ValueRow,
} from '../types.ts';
import { collectSettingsValues } from './collect-settings-values.ts';
import type { StoredValue } from './collect-settings-values.ts';

export interface SettingsContext<
  Owner extends string,
  Type extends string,
  Schema extends z.ZodObject,
> {
  readonly subjectType: `${Owner}.${Type}`;
  readonly kind: `${Owner}.${Type}-changed`;
  readonly names: TableNames;
  readonly schema: Schema;
  readonly patchSchema: z.ZodType<Readonly<Record<string, unknown>>>;
  readonly defaults: z.output<Schema>;
}

// Opens the payload of the event that set each key, so a value is read only while its event holds it.
export async function readSettings<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Schema extends z.ZodObject,
>(
  tx: SettingsReadTx<SettingsScope<Owner, Type, Tables>>,
  context: SettingsContext<Owner, Type, Schema>,
): Promise<SettingsRead<z.output<Schema>>> {
  const rows = await toTableReader<ValueRow>(tx.db)
    .selectFrom(context.names.values)
    .select(['key', 'event_id'])
    .orderBy('key')
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  const stored = rows.map((row) => {
    const opened = payloads.get(row.event_id);

    invariant(opened !== undefined, 'a batch holds an entry for each ID it was given');

    return toStoredValue(row.key, opened);
  });

  const collected = collectSettingsValues(context.schema, context.defaults, stored);

  return { ...collected, version: await readSettingsVersion(tx.db, context.names) };
}

function toStoredValue(key: string, opened: PayloadOpened): StoredValue {
  return match(opened)
    .with({ kind: 'present' }, (present): StoredValue => {
      const values = present.payload['values'];

      return { key, kind: 'present', value: isRecord(values) ? values[key] : undefined };
    })
    .with({ kind: 'erased' }, (): StoredValue => ({ key, kind: 'erased' }))
    .with({ kind: 'damaged' }, (damaged): StoredValue => ({
      key,
      kind: 'damaged',
      detail: damaged.detail,
    }))
    .exhaustive();
}

async function readSettingsVersion(db: object, names: TableNames): Promise<number> {
  const row = await toTableReader<AuditRow>(db)
    .selectFrom(names.audit)
    .select('version')
    .orderBy('version', 'desc')
    .limit(1)
    .executeTakeFirst();

  return row?.version ?? 0;
}
