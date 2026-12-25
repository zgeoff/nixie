import type { JsonObject } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { toTableReader } from '../tables/to-table-reader.ts';
import type {
  AuditRow,
  ChangeOptions,
  PatchIssue,
  SettingsChange,
  SettingsScope,
  SettingsWriteTx,
  TableShape,
} from '../types.ts';
import { collectNamedValues } from './collect-named-values.ts';
import { pickSettingsChange } from './pick-settings-change.ts';
import type { SettingsContext } from './read-settings.ts';
import { readSettings } from './read-settings.ts';

const jsonValuesSchema = z.record(z.string(), z.json());

// Checks the patch against the feature's schema, then appends one event that carries the changed
// values sealed in its payload and only the keys and version in the clear.
export async function writeSettingsChange<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Schema extends z.ZodObject,
>(
  tx: SettingsWriteTx<SettingsScope<Owner, Type, Tables>>,
  context: SettingsContext<Owner, Type, Schema>,
  patch: unknown,
  options: ChangeOptions,
): Promise<SettingsChange<z.output<Schema>>> {
  const parsed = context.patchSchema.safeParse(patch);

  if (!parsed.success) {
    return { kind: 'invalid', issues: toSettingsIssues(parsed.error) };
  }

  const current = await readSettings(tx, context);

  const step = pickSettingsChange(
    {
      version: current.version,
      values: current.values,
      issueKeys: current.issues.map((issue) => issue.key),
    },
    collectNamedValues(patch, parsed.data),
    options.base,
  );

  return match(step)
    .with({ kind: 'stale' }, (stale) => stale)
    .with({ kind: 'unchanged' }, () => ({
      kind: 'unchanged' as const,
      values: current.values,
      version: current.version,
    }))
    .with({ kind: 'apply' }, async (apply) => {
      const json = jsonValuesSchema.safeParse(apply.values);

      if (!json.success) {
        return { kind: 'invalid' as const, issues: toSettingsIssues(json.error) };
      }

      const readBack = collectReadBackIssues(json.data, context.patchSchema.safeParse(json.data));

      if (readBack.length > 0) {
        return { kind: 'invalid' as const, issues: readBack };
      }

      const values: JsonObject = structuredClone(json.data);

      const subject = await readSettingsSubject(tx, context);

      await tx.append({
        kind: context.kind,
        subject,
        clear: { settings: { version: apply.version, keys: [...apply.changed] } },
        copies: [],
        payload: { values },
      });

      const after = await readSettings(tx, context);

      return {
        kind: 'applied' as const,
        values: after.values,
        version: after.version,
        changed: apply.changed,
      };
    })
    .exhaustive();
}

function toSettingsIssues(error: z.ZodError): readonly PatchIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map((part) => (typeof part === 'symbol' ? String(part) : part)),
    message: issue.message,
  }));
}

// A stored value is parsed again on each read, so a value that parses to something else would read
// back changed.
function collectReadBackIssues(
  written: Readonly<Record<string, unknown>>,
  readBack: z.ZodSafeParseResult<Readonly<Record<string, unknown>>>,
): readonly PatchIssue[] {
  return Object.keys(written)
    .filter(
      (key) =>
        !readBack.success || JSON.stringify(readBack.data[key]) !== JSON.stringify(written[key]),
    )
    .map((key) => ({
      path: [key],
      message: `the value of ${key} would read back as a different value`,
    }));
}

// Every change of one settings type sits under one subject, so forgetting it returns every key to
// its default.
async function readSettingsSubject<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Schema extends z.ZodObject,
>(
  tx: SettingsWriteTx<SettingsScope<Owner, Type, Tables>>,
  context: SettingsContext<Owner, Type, Schema>,
): Promise<{ readonly type: `${Owner}.${Type}`; readonly id: string }> {
  const row = await toTableReader<AuditRow>(tx.db)
    .selectFrom(context.names.audit)
    .select('subject_id')
    .limit(1)
    .executeTakeFirst();

  return row === undefined
    ? tx.newSubject(context.subjectType)
    : { type: context.subjectType, id: row.subject_id };
}
