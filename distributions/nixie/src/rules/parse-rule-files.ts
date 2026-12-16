import { isRecord } from '@zgeoff/std';
import type { z } from 'zod';
import { RULE_FIELD_NAMES, rulesFileSchema } from './rules-file-schema.ts';
import type { RuleBody } from './rules-file-schema.ts';
import type { NixieRule, RuleMatchFields } from './types.ts';

export interface RuleFileProblem {
  readonly path: string;
  readonly reason: string;
}

// A field this release can't read. An allow rule that holds one is skipped whole, so it matches
// nothing; an ask or deny rule drops the field and keeps the rest, so it matches more. A condition
// stays, and reads as one that errors: an allow rule never matches on it, and an ask or a deny asks.
export interface RuleFileWarning {
  readonly path: string;
  readonly ruleID: string;
  readonly field: string;
  readonly action: 'skipped' | 'dropped' | 'unchecked';
}

export type ParsedRuleFiles =
  | {
      readonly kind: 'parsed';
      readonly rules: readonly NixieRule[];
      readonly warnings: readonly RuleFileWarning[];
    }
  | { readonly kind: 'refused'; readonly problems: readonly RuleFileProblem[] };

// Takes each rules file's path and text. Every rule ID names one rule across all files.
export function parseRuleFiles(files: ReadonlyMap<string, string>): ParsedRuleFiles {
  const problems: RuleFileProblem[] = [];
  const warnings: RuleFileWarning[] = [];

  const byID = new Map<string, { readonly path: string; readonly rule: NixieRule }>();

  for (const [path, text] of [...files].toSorted(([left], [right]) => (left < right ? -1 : 1))) {
    const parsed = parseRuleFile(path, text);

    if (parsed.kind === 'refused') {
      problems.push(...parsed.problems);
      continue;
    }

    warnings.push(...parsed.warnings);

    for (const rule of parsed.rules) {
      const seen = byID.get(rule.id);

      if (seen === undefined) {
        byID.set(rule.id, { path, rule });
      } else {
        problems.push({
          path,
          reason: `the rule ID ${rule.id} is also in ${seen.path}, and an ID names one rule`,
        });
      }
    }
  }

  return problems.length > 0
    ? { kind: 'refused', problems }
    : {
        kind: 'parsed',
        rules: [...byID.values()]
          .map((entry) => entry.rule)
          .toSorted((left, right) => (left.id < right.id ? -1 : 1)),
        warnings,
      };
}

function parseRuleFile(path: string, text: string): ParsedRuleFiles {
  const yaml = parseYAML(text);

  if (yaml instanceof Error) {
    return { kind: 'refused', problems: [{ path, reason: yaml.message }] };
  }

  if (yaml === null) {
    return { kind: 'parsed', rules: [], warnings: [] };
  }

  const stripped = stripUnreadFields(path, yaml);
  const result = rulesFileSchema.safeParse(stripped.yaml);

  if (!result.success) {
    return {
      kind: 'refused',
      problems: result.error.issues.map((issue) => ({ path, reason: formatIssue(issue) })),
    };
  }

  const kept = Object.entries(result.data).filter(([id]) => !stripped.skippedIDs.has(id));

  const unchecked = kept
    .filter(([, body]) => body.cel !== undefined)
    .map(([ruleID]) => ({ path, ruleID, field: 'cel', action: 'unchecked' }) as const);

  return {
    kind: 'parsed',
    rules: kept.map(([id, body]) => toRule(id, body)),
    warnings: [...stripped.warnings, ...unchecked],
  };
}

function parseYAML(text: string): unknown {
  try {
    return Bun.YAML.parse(text);
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

// A skipped allow rule keeps its fields in the YAML, so the schema still checks it before the rule
// is left out.
function stripUnreadFields(
  path: string,
  yaml: unknown,
): {
  readonly yaml: unknown;
  readonly warnings: readonly RuleFileWarning[];
  readonly skippedIDs: ReadonlySet<string>;
} {
  if (!isRecord(yaml)) {
    return { yaml, warnings: [], skippedIDs: new Set() };
  }

  const skippedIDs = new Set<string>();

  const warnings: RuleFileWarning[] = [];
  const kept: Record<string, unknown> = {};

  for (const [ruleID, body] of Object.entries(yaml)) {
    const unread = isRecord(body) ? collectUnreadFields(body) : [];

    if (!isRecord(body) || unread.length === 0) {
      kept[ruleID] = body;
      continue;
    }

    const action = body['outcome'] === 'allow' ? 'skipped' : 'dropped';

    warnings.push(...unread.map((field) => ({ path, ruleID, field, action }) as const));

    kept[ruleID] = Object.fromEntries(
      Object.entries(body).filter(([field]) => !unread.includes(field)),
    );

    if (action === 'skipped') {
      skippedIDs.add(ruleID);
    }
  }

  return { yaml: kept, warnings, skippedIDs };
}

// No call here says where its content came from, so a rule's sources field is read as a field
// this release does not know.
const UNREAD_FIELDS: ReadonlySet<string> = new Set(['sources']);

// An except block on an allow rule carves calls out, so a block field it can't read would let the
// rule allow more: that rule is skipped too. On an ask or a deny, such a block only skips less.
function collectUnreadFields(body: Readonly<Record<string, unknown>>): string[] {
  const own = Object.keys(body).filter(
    (field) => !RULE_FIELD_NAMES.has(field) || UNREAD_FIELDS.has(field),
  );

  const blocks = Array.isArray(body['except']) ? body['except'] : [];

  const inBlocks =
    body['outcome'] === 'allow' &&
    blocks.some(
      (block: unknown) =>
        isRecord(block) && Object.keys(block).some((field) => UNREAD_FIELDS.has(field)),
    )
      ? ['except.sources']
      : [];

  return [...own, ...inBlocks];
}

function formatIssue(issue: z.core.$ZodIssue): string {
  const at = issue.path.map(String).join('.');

  return at.length === 0 ? issue.message : `${at}: ${issue.message}`;
}

function toRule(id: string, body: RuleBody): NixieRule {
  return {
    id,
    outcome: body.outcome,
    ...toMatchFields(body),
    ...(body.except === undefined
      ? {}
      : { except: body.except.map((block) => toMatchFields(block)) }),
    ...(body.expires === undefined ? {} : { expiresAtMs: Date.parse(body.expires) }),
    hasCondition: body.cel !== undefined,
    ...(body.note === undefined ? {} : { note: body.note }),
  };
}

// The match fields as the schema reads them, where a field it didn't find is undefined.
type ParsedFields = { readonly [Key in keyof RuleMatchFields]?: RuleMatchFields[Key] | undefined };

function toMatchFields(fields: ParsedFields): RuleMatchFields {
  return {
    ...(fields.tools === undefined ? {} : { tools: fields.tools }),
    ...(fields.effects === undefined ? {} : { effects: fields.effects }),
    ...(fields.contexts === undefined ? {} : { contexts: fields.contexts }),
    ...(fields.tasks === undefined ? {} : { tasks: fields.tasks }),
    ...(fields.checks === undefined ? {} : { checks: fields.checks }),
    ...(fields.destinations === undefined ? {} : { destinations: fields.destinations }),
    ...(fields.vaultGroups === undefined ? {} : { vaultGroups: fields.vaultGroups }),
  };
}
