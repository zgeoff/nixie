import type { z } from 'zod';
import type { SettingsIssue } from '../types.ts';

// A key's stored value as its event's payload gave it, or why it couldn't.
export type StoredValue =
  | { readonly key: string; readonly kind: 'present'; readonly value: unknown }
  | { readonly key: string; readonly kind: 'erased' }
  | { readonly key: string; readonly kind: 'damaged'; readonly detail: string };

export interface CollectedValues<Values> {
  readonly values: Values;
  readonly issues: readonly SettingsIssue[];
}

// Each key the schema names, from its stored value when that still parses, and from the defaults
// otherwise. An erased value is a forgotten change and reads as the default with no issue. A stored
// key the schema no longer names is left out.
export function collectSettingsValues<Schema extends z.ZodObject>(
  schema: Schema,
  defaults: z.output<Schema>,
  stored: readonly StoredValue[],
): CollectedValues<z.output<Schema>> {
  const fields: Readonly<Record<string, z.ZodType>> = schema.shape;
  const merged: Record<string, unknown> = { ...defaults };
  const issues: SettingsIssue[] = [];

  for (const entry of stored) {
    const field = Object.hasOwn(fields, entry.key) ? fields[entry.key] : undefined;

    if (field === undefined || entry.kind === 'erased') {
      continue;
    }

    if (entry.kind === 'damaged') {
      issues.push({
        key: entry.key,
        message: `the stored value of ${entry.key} is damaged, so its default applies: ${entry.detail}`,
      });

      continue;
    }

    const parsed = field.safeParse(entry.value);

    if (parsed.success) {
      merged[entry.key] = parsed.data;
    } else {
      issues.push({
        key: entry.key,
        message: `the stored value of ${entry.key} no longer fits the schema, so its default applies`,
      });
    }
  }

  return { values: schema.parse(merged), issues };
}
