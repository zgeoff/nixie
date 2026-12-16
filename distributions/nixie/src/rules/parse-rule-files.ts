import { isRecord } from '@zgeoff/std';
import type { z } from 'zod';
import { collectRuleIssues } from './collect-rule-issues.ts';
import type { RuleIssues } from './collect-rule-issues.ts';
import { nixieRuleCatalog } from './nixie-rule-catalog.ts';
import { RULE_FIELD_NAMES, rulesFileSchema } from './rules-file-schema.ts';
import type { RuleBody } from './rules-file-schema.ts';
import type { NixieRule } from './types.ts';

export interface RuleFileProblem {
  readonly path: string;
  readonly reason: string;
}

// What nixie did with a part of a rule it can't read or match, in words for the owner.
export interface RuleFileWarning {
  readonly path: string;
  readonly ruleID: string;
  readonly message: string;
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

  const read = kept.map(([id, body]) => ({
    id,
    body,
    issues: collectRuleIssues(id, body, nixieRuleCatalog),
  }));

  const problems = read.flatMap((rule) => rule.issues.problems.map((reason) => ({ path, reason })));

  if (problems.length > 0) {
    return { kind: 'refused', problems };
  }

  const unchecked = kept
    .filter(([, body]) => body.cel !== undefined)
    .map(([ruleID]) => ({
      path,
      ruleID,
      message:
        "this release can't check conditions, so the rule never allows, and an ask or a deny asks",
    }));

  return {
    kind: 'parsed',
    rules: read.map((rule) => toRule(rule.id, rule.body, rule.issues)),
    warnings: [
      ...stripped.warnings,
      ...read.flatMap((rule) =>
        rule.issues.warnings.map((message) => ({ path, ruleID: rule.id, message })),
      ),
      ...unchecked,
    ],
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
    if (!isRecord(body)) {
      kept[ruleID] = body;
      continue;
    }

    const stripped = stripRule(body);

    warnings.push(...stripped.messages.map((message) => ({ path, ruleID, message })));

    kept[ruleID] = stripped.body;

    if (stripped.isSkipped) {
      skippedIDs.add(ruleID);
    }
  }

  return { yaml: kept, warnings, skippedIDs };
}

// No call here says where its content came from, so sources is a field this release can't read.
const UNREAD_FIELDS: ReadonlySet<string> = new Set(['sources']);

// An allow rule that holds a field it can't read, in itself or in an except block, is skipped, so
// it allows nothing. An ask or a deny drops such a field, so it matches more, and drops an except
// block that holds one, since the block would carve out more than the owner wrote.
function stripRule(body: Readonly<Record<string, unknown>>): {
  readonly body: Readonly<Record<string, unknown>>;
  readonly messages: readonly string[];
  readonly isSkipped: boolean;
} {
  const isAllow = body['outcome'] === 'allow';

  const own = Object.keys(body).filter(
    (field) => !RULE_FIELD_NAMES.has(field) || UNREAD_FIELDS.has(field),
  );

  const blocks: readonly unknown[] = Array.isArray(body['except']) ? body['except'] : [];

  const unreadBlocks = blocks.filter(
    (block) => isRecord(block) && Object.keys(block).some((field) => UNREAD_FIELDS.has(field)),
  );

  if (isAllow) {
    const fields = [...own, ...(unreadBlocks.length > 0 ? ['except.sources'] : [])];

    return {
      body: Object.fromEntries(Object.entries(body).filter(([field]) => !own.includes(field))),
      messages: fields.map(
        (field) => `this release can't read ${field}, so the allow rule is skipped`,
      ),
      isSkipped: fields.length > 0,
    };
  }

  const keptBlocks = blocks.filter((block) => !unreadBlocks.includes(block));

  const rest = Object.fromEntries(
    Object.entries(body).filter(([field]) => !own.includes(field) && field !== 'except'),
  );

  return {
    body: keptBlocks.length === 0 ? rest : { ...rest, except: keptBlocks },
    messages: [
      ...own.map((field) => `this release can't read ${field}, so the rule matches without it`),
      ...unreadBlocks.map(
        () =>
          "this release can't read sources in an except block, so the block is dropped and the rule applies to those calls too",
      ),
    ],
    isSkipped: false,
  };
}

function formatIssue(issue: z.core.$ZodIssue): string {
  const at = issue.path.map(String).join('.');

  return at.length === 0 ? issue.message : `${at}: ${issue.message}`;
}

function toRule(id: string, body: RuleBody, issues: RuleIssues): NixieRule {
  return {
    id,
    outcome: body.outcome,
    ...issues.fields,
    ...(issues.except === undefined ? {} : { except: issues.except }),
    ...(body.expires === undefined ? {} : { expiresAtMs: Date.parse(body.expires) }),
    hasCondition: body.cel !== undefined,
    ...(body.note === undefined ? {} : { note: body.note }),
  };
}
