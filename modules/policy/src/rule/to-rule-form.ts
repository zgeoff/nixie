import type { JSONObject } from '@heynixie/log/records';
import { match } from 'ts-pattern';
import type { Rule, RuleCheck, RuleExceptBlock, RuleForm } from '../types';
import { toCanonicalText } from '../utils/to-canonical-text';

export function toRuleForm(rule: Rule): RuleForm {
  return {
    id: rule.id,
    outcome: rule.outcome,
    ...toMatchFieldsForm(rule),
    ...(rule.except === undefined ? {} : { except: toSortedBlocks(rule.except) }),
    ...(rule.expires === undefined ? {} : { expires: new Date(rule.expires).toISOString() }),
    ...(rule.mandate === undefined ? {} : { mandate: rule.mandate }),
    ...(rule.lift === undefined
      ? {}
      : { lift: { perAction: rule.lift.perAction, budget: rule.lift.budget } }),
    ...(rule.cel === undefined ? {} : { cel: rule.cel.normalize('NFC') }),
    ...(rule.note === undefined ? {} : { note: rule.note.normalize('NFC') }),
  };
}

type BlockForm = {
  [Key in keyof RuleExceptBlock]?: Exclude<RuleExceptBlock[Key], undefined>;
} & JSONObject;

// The match fields of a rule or of one except block, each list sorted with its duplicates dropped.
function toMatchFieldsForm(fields: RuleExceptBlock): BlockForm {
  return {
    ...(fields.tools === undefined ? {} : { tools: toSortedText(fields.tools) }),
    ...(fields.effects === undefined ? {} : { effects: toSortedSet(fields.effects) }),
    ...(fields.contexts === undefined ? {} : { contexts: toSortedSet(fields.contexts) }),
    ...(fields.tasks === undefined ? {} : { tasks: toSortedText(fields.tasks) }),
    ...(fields.checks === undefined ? {} : { checks: toSortedChecks(fields.checks) }),
    ...(fields.destinations === undefined
      ? {}
      : { destinations: toSortedText(fields.destinations) }),
    ...(fields.sources === undefined ? {} : { sources: toSortedSet(fields.sources) }),
    ...(fields.vaultGroups === undefined ? {} : { vaultGroups: toSortedText(fields.vaultGroups) }),
  };
}

function toSortedText(items: readonly string[]): string[] {
  return toSortedSet(items.map((item) => item.normalize('NFC')));
}

function toSortedSet<Item extends string>(items: readonly Item[]): Item[] {
  return [...new Set(items)].toSorted();
}

function toSortedChecks(checks: readonly RuleCheck[]): RuleCheck[] {
  const unique = new Map(
    checks.map((check) => {
      const form = toCheckForm(check);

      return [JSON.stringify(form), form] as const;
    }),
  );

  return [...unique.entries()]
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([, check]) => check);
}

function toCheckForm(check: RuleCheck): RuleCheck {
  return match(check)
    .with({ op: 'eq' }, (eq): RuleCheck => ({ ...eq, value: toScalarForm(eq.value) }))
    .with({ op: 'in' }, (within): RuleCheck => ({
      ...within,
      value: [
        ...new Map(
          within.value.map((value) => [JSON.stringify(toScalarForm(value)), toScalarForm(value)]),
        ).entries(),
      ]
        .toSorted(([left], [right]) => (left < right ? -1 : 1))
        .map(([, value]) => value),
    }))
    .with({ op: 'matches' }, (pattern): RuleCheck => ({
      ...pattern,
      value: pattern.value.normalize('NFC'),
    }))
    .exhaustive();
}

function toScalarForm(value: string | number | boolean): string | number | boolean {
  return typeof value === 'string' ? value.normalize('NFC') : value;
}

function toSortedBlocks(blocks: readonly RuleExceptBlock[]): BlockForm[] {
  const unique = new Map(
    blocks.map((block) => {
      const form = toMatchFieldsForm(block);

      return [toCanonicalText(form), form] as const;
    }),
  );

  return [...unique.entries()]
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([, block]) => block);
}
