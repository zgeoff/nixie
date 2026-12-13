import { match } from 'ts-pattern';
import type { Rule, RuleCheck } from '../types';
import { isCommandMatch } from './is-command-match';
import { isDestinationInside } from './is-destination-inside';
import { isPatternInside } from './is-pattern-inside';
import { isPatternMatch } from './is-pattern-match';
import { toRuleForm } from './to-rule-form';

// An allow rule reads its lists and its blocks the opposite way to an ask or a deny rule, so a rule
// lies inside another only when both read them the same way.
export function isRuleMatchInside(inner: Rule, outer: Rule): boolean {
  return (
    (inner.outcome === 'allow') === (outer.outcome === 'allow') &&
    inner.cel === outer.cel &&
    isSooner(inner.expires, outer.expires) &&
    isPatternListInside(inner.tools, outer.tools, isToolPatternInside) &&
    isSetInside(inner.effects, outer.effects) &&
    isSetInside(inner.contexts, outer.contexts) &&
    isSetInside(inner.tasks, outer.tasks) &&
    isSetInside(inner.sources, outer.sources) &&
    isSetInside(inner.vaultGroups, outer.vaultGroups) &&
    isPatternListInside(inner.destinations, outer.destinations, (pattern, wide) =>
      isDestinationInside(pattern, wide, { id: inner.id, isAllow: inner.outcome === 'allow' }),
    ) &&
    (outer.checks ?? []).every((weak) =>
      (inner.checks ?? []).some((strong) => isCheckImplied(strong, weak)),
    ) &&
    isEachBlockKept(inner, outer)
  );
}

function isSooner(inner: string | undefined, outer: string | undefined): boolean {
  return outer === undefined || (inner !== undefined && Date.parse(inner) <= Date.parse(outer));
}

function isPatternListInside(
  inner: readonly string[] | undefined,
  outer: readonly string[] | undefined,
  isInside: (inner: string, outer: string) => boolean,
): boolean {
  if (outer === undefined) {
    return true;
  }

  return (
    inner !== undefined && inner.every((pattern) => outer.some((wide) => isInside(pattern, wide)))
  );
}

// A tool pattern matches a call by its whole name or by the tool before a variant, so an exact
// variant such as task.start/sandbox lies inside a pattern that matches its tool.
function isToolPatternInside(inner: string, outer: string): boolean {
  const [tool = inner] = inner.split('/', 1);

  return (
    isPatternInside(inner, outer) ||
    (inner.includes('/') && !inner.includes('*') && isPatternMatch(outer, tool))
  );
}

function isSetInside<Item>(
  inner: readonly Item[] | undefined,
  outer: readonly Item[] | undefined,
): boolean {
  if (outer === undefined) {
    return true;
  }

  return inner !== undefined && inner.every((item) => outer.includes(item));
}

function isCheckImplied(strong: RuleCheck, weak: RuleCheck): boolean {
  if (strong.arg !== weak.arg) {
    return false;
  }

  const values = match(strong)
    .with({ op: 'eq' }, (eq) => [eq.value])
    .with({ op: 'in' }, (within) => within.value)
    .with({ op: 'matches' }, () => null)
    .exhaustive();

  return match(weak)
    .with({ op: 'eq' }, (eq) => values?.length === 1 && isSameScalar(values[0], eq.value))
    .with(
      { op: 'in' },
      (within) =>
        values !== null &&
        values.every((value) => within.value.some((listed) => isSameScalar(value, listed))),
    )
    .with({ op: 'matches' }, (pattern) =>
      strong.op === 'matches'
        ? isPatternInside(strong.value, pattern.value)
        : values !== null &&
          values.every(
            (value) => typeof value === 'string' && isValueMatched(pattern.value, value, weak.arg),
          ),
    )
    .exhaustive();
}

function isSameScalar(
  left: string | number | boolean | undefined,
  right: string | number | boolean,
): boolean {
  return typeof left === 'string' && typeof right === 'string'
    ? left.normalize('NFC') === right.normalize('NFC')
    : left === right;
}

const commandArg = 'command';

// A command check reads the value as a syntax tree, so a value such as `ls; rm x` passes it only
// when every reading of the check would pass it too.
function isValueMatched(pattern: string, value: string, arg: string): boolean {
  return isPatternMatch(pattern, value) && (arg !== commandArg || isCommandMatch(pattern, value));
}

// A block skips calls the rule would otherwise match, so the inner rule matches no more than the
// outer only when it skips at least what the outer skips. Blocks compare by canonical form, so a
// changed block counts as one removed and one added.
function isEachBlockKept(inner: Rule, outer: Rule): boolean {
  const kept = new Set(collectBlockForms(inner));

  return collectBlockForms(outer).every((block) => kept.has(block));
}

function collectBlockForms(rule: Rule): readonly string[] {
  const form = toRuleForm({ id: rule.id, outcome: rule.outcome, ...pickExcept(rule) });

  return (form.except ?? []).map((block) => JSON.stringify(block));
}

function pickExcept(rule: Rule): Pick<Rule, 'except'> {
  if (rule.except === undefined) {
    return {};
  }

  // Compare the two spellings without rewriting stored rules or their hashes.
  const except = rule.except.map((block) =>
    block.destinations === undefined
      ? block
      : {
          ...block,
          destinations: block.destinations.map((value) => (value === '@self' ? '@owner' : value)),
        },
  );

  return { except };
}
