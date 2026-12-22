import { match } from 'ts-pattern';
import { evaluateCondition } from '../condition/evaluate-condition';
import { isLegacyPlaceRuleID, isPlaceRuleID } from '../place/place-rule-ids';
import type { Rule, RuleCall, RuleCheck, RuleExceptBlock } from '../types';
import { toolShapes } from '../utils/tool-shapes';
import { findArgument } from './find-argument';
import { isCommandMatch, isCommandMentioned } from './is-command-match';
import { isPatternMatch } from './is-pattern-match';
import { isRuleDestinationMatch } from './is-rule-destination-match';
import { isToolMatch } from './is-tool-match';

export type RuleMatch =
  | { readonly kind: 'match' }
  | { readonly kind: 'miss' }
  | { readonly kind: 'error'; readonly code: string; readonly missing?: string };

// A condition that errors is no match for an allow, and counts as a match for an ask. A deny whose
// condition errors is no match here; the decision point sets it aside and asks.
export function isRuleMatch(rule: Rule, call: RuleCall): boolean {
  const matched = matchRule(rule, call);

  return matched.kind === 'match' || (matched.kind === 'error' && rule.outcome === 'ask');
}

// An allow rule that holds a lift, which only an older release wrote, matches nothing: it never
// widens to a plain allow.
export function matchRule(rule: Rule, call: RuleCall): RuleMatch {
  if (!isFixedMatch(rule, call) || (rule.outcome === 'allow' && rule.lift !== undefined)) {
    return { kind: 'miss' };
  }

  if (rule.cel === undefined) {
    return { kind: 'match' };
  }

  const direct = evaluateCondition(rule, call);

  const result =
    direct.kind === 'false' && rule.outcome !== 'allow' && isSkillChange(call.tool)
      ? evaluateCondition(rule, { ...call, tool: 'skill.write' })
      : direct;

  return match(result)
    .with({ kind: 'true' }, (): RuleMatch => ({ kind: 'match' }))
    .with({ kind: 'false' }, (): RuleMatch => ({ kind: 'miss' }))
    .with({ kind: 'error' }, (failed): RuleMatch => failed)
    .exhaustive();
}

function isSkillChange(tool: string): boolean {
  return tool === 'skill.edit' || tool === 'skill.retire';
}

function isFixedMatch(rule: Rule, call: RuleCall): boolean {
  const isAllow = rule.outcome === 'allow';

  // a block reads the destinations the other way to its rule, so a call that a block covers only in
  // part gets the stricter outcome
  const read: FieldsRead = {
    isCovering: isAllow,
    matcher: rule,
    isVacuous: isAllow && !isPlaceRuleID(rule.id) && !isLegacyPlaceRuleID(rule.id),
  };

  const blockRead: FieldsRead = {
    isCovering: !isAllow,
    matcher: { id: rule.id, outcome: isAllow ? 'deny' : 'allow' },
    isVacuous: false,
  };

  return (
    (rule.expires === undefined || call.at < Date.parse(rule.expires)) &&
    isFieldsMatch(rule, call, read) &&
    !(rule.except ?? []).some((block) => isFieldsMatch(block, call, blockRead))
  );
}

interface FieldsRead {
  readonly isCovering: boolean;

  // the rule whose outcome and ID pick the matcher that reads a destination pattern
  readonly matcher: Pick<Rule, 'id' | 'outcome'>;

  // an allow rule with destinations covers a call that declares none, except a place rule and an
  // older release's place-read and place-act rules
  readonly isVacuous: boolean;
}

// `isCovering` reads the lists the way an allow rule covers a call, every value listed; otherwise
// on any one value, as an ask rule does. A block reads them the opposite way to its rule, so a call
// that a block covers only in part gets the stricter outcome.
function isFieldsMatch(fields: RuleExceptBlock, call: RuleCall, read: FieldsRead): boolean {
  const isCovering = read.isCovering;

  return (
    (fields.tools === undefined ||
      fields.tools.some(
        (pattern) =>
          isToolMatch(pattern, call.tool) ||
          (!isCovering && isSkillChange(call.tool) && isToolMatch(pattern, 'skill.write')),
      )) &&
    (fields.contexts === undefined || fields.contexts.includes(call.context)) &&
    (fields.tasks === undefined || (call.task !== null && fields.tasks.includes(call.task))) &&
    (fields.effects === undefined || isListMatch(fields.effects, call.effects, isCovering)) &&
    (fields.sources === undefined || isListMatch(fields.sources, call.sources, isCovering)) &&
    (fields.vaultGroups === undefined ||
      (call.entryGroup !== undefined &&
        call.entryGroup !== null &&
        fields.vaultGroups.includes(call.entryGroup))) &&
    (fields.destinations === undefined || isDestinationMatch(fields.destinations, call, read)) &&
    (fields.checks === undefined ||
      fields.checks.every((check) => isCheckMet(check, call, isCovering)))
  );
}

function isListMatch<Item>(
  listed: readonly Item[],
  held: readonly Item[],
  isCovering: boolean,
): boolean {
  return isCovering
    ? held.length > 0 && held.every((item) => listed.includes(item))
    : held.some((item) => listed.includes(item));
}

function isDestinationMatch(
  patterns: readonly string[],
  call: RuleCall,
  read: FieldsRead,
): boolean {
  const isFit = (index: number): boolean =>
    isRuleDestinationMatch(
      { ...read.matcher, destinations: patterns },
      call.destinations[index] ?? '',
      call.destinationFacts?.[index],
    );

  const indexes = call.destinations.map((_, index) => index);

  if (!read.isCovering) {
    return indexes.some((index) => isFit(index));
  }

  return indexes.length === 0 ? read.isVacuous : indexes.every((index) => isFit(index));
}

function isCheckMet(check: RuleCheck, call: RuleCall, isCovering: boolean): boolean {
  const value = findArgument(call.args, check.arg);
  const values: readonly unknown[] = Array.isArray(value) ? value : [value];

  if (value === undefined || values.length === 0) {
    return false;
  }

  const isCommand = toolShapes
    .list()
    .some(
      (shape) =>
        shape.kind === 'command' && shape.tool === call.tool && shape.argument === check.arg,
    );

  const isPassing = (item: unknown): boolean =>
    isCheckPassed(check, item, { isCommand, isAllow: isCovering });

  return isCovering
    ? values.every((item) => isPassing(item))
    : values.some((item) => isPassing(item));
}

interface CommandRead {
  readonly isCommand: boolean;
  readonly isAllow: boolean;
}

function isCheckPassed(check: RuleCheck, value: unknown, read: CommandRead): boolean {
  return match(check)
    .with({ op: 'eq' }, (eq) => isSameScalar(eq.value, value))
    .with({ op: 'in' }, (within) => within.value.some((listed) => isSameScalar(listed, value)))
    .with(
      { op: 'matches' },
      (pattern) => typeof value === 'string' && isMatches(pattern.value, value, read),
    )
    .exhaustive();
}

function isSameScalar(listed: string | number | boolean, value: unknown): boolean {
  return typeof listed === 'string' && typeof value === 'string'
    ? listed.normalize('NFC') === value.normalize('NFC')
    : listed === value;
}

// A command that a rule reads as a syntax tree passes an allow rule only when it is plain commands,
// and a deny or ask rule reads it more loosely, so a line the tree refuses still meets the rule.
function isMatches(pattern: string, value: string, read: CommandRead): boolean {
  if (!read.isCommand) {
    return isPatternMatch(pattern, value);
  }

  return read.isAllow ? isCommandMatch(pattern, value) : isCommandMentioned(pattern, value);
}
