import { match } from 'ts-pattern';
import type { Rule, RuleCheck, RuleContext, RuleSource } from '../types';
import { ruleContexts } from './rule-contexts';
import type { VaultGroupNames } from './vault-group-names';

export function renderRule(rule: Rule, groupNames?: VaultGroupNames): string {
  const isAllow = rule.outcome === 'allow';

  const lead = match(rule.outcome)
    .with('allow', () => '**Allow**')
    .with('ask', () => '**Ask** before')
    .with('deny', () => '**Deny**')
    .exhaustive();

  const subject =
    rule.tools === undefined ? 'a call' : joinOr(rule.tools.map((tool) => renderTool(tool)));

  const conditions = [
    ...(rule.effects === undefined ? [] : [renderEffects(rule.effects, isAllow)]),
    ...(rule.contexts === undefined ? [] : [renderContexts(rule.contexts)]),
    ...(rule.definitions === undefined
      ? []
      : [
          `it runs as a task of the definition ${joinOr(rule.definitions.map((definition) => renderCode(definition)))}`,
        ]),
    ...(rule.checks ?? []).map((check) => renderCheck(check)),
    ...(rule.destinations === undefined ? [] : [renderDestinations(rule.destinations, isAllow)]),
    ...(rule.sources === undefined ? [] : [renderSources(rule.sources, isAllow)]),
    ...(rule.vaultGroups === undefined
      ? []
      : [
          `the entry sits in the vault group ${joinOr(rule.vaultGroups.map((group) => renderCode(groupNames?.get(group) ?? group)))}`,
        ]),
  ];

  const when = conditions.length === 0 ? '' : ` when ${joinAnd(conditions)}`;
  const until = rule.expires === undefined ? '' : `, until ${rule.expires}`;
  const cel = rule.cel === undefined ? '' : ', when its condition holds';

  const lift =
    rule.lift === undefined
      ? ''
      : `, with no ask for a purchase of up to $${rule.lift.perAction} each within the budget ${renderCode(rule.lift.budget)}`;

  return `${lead} ${subject}${when}${until}${lift}${cel}.`;
}

function joinOr(items: readonly string[]): string {
  return joinList(items, 'or');
}

function joinList(items: readonly string[], word: string): string {
  const last = items.at(-1) ?? '';

  return items.length <= 1 ? last : `${items.slice(0, -1).join(', ')} ${word} ${last}`;
}

const taskStartPrefix = 'task.start/';

function renderTool(tool: string): string {
  const variant = tool.startsWith(taskStartPrefix) ? tool.slice(taskStartPrefix.length) : '';

  return variant === '' || variant.includes('*')
    ? renderCode(tool)
    : `starting a task in ${variant}`;
}

function renderCode(text: string): string {
  return `\`${text}\``;
}

function renderEffects(effects: readonly string[], isAllow: boolean): string {
  const listed = joinOr(effects.map((effect) => renderCode(effect)));

  return isAllow ? `every effect it has is ${listed}` : `it has the effect ${listed}`;
}

function renderContexts(contexts: readonly RuleContext[]): string {
  return `it runs in ${joinOr(contexts.map((context) => ruleContexts.getLabel(context)))}`;
}

function renderCheck(check: RuleCheck): string {
  const arg = renderCode(check.arg);

  return match(check)
    .with({ op: 'eq' }, (eq) => `${arg} is ${renderCode(String(eq.value))}`)
    .with(
      { op: 'in' },
      (within) => `${arg} is ${joinOr(within.value.map((value) => renderCode(String(value))))}`,
    )
    .with({ op: 'matches' }, (pattern) => `${arg} matches ${renderCode(pattern.value)}`)
    .exhaustive();
}

function renderDestinations(destinations: readonly string[], isAllow: boolean): string {
  const listed = joinOr(destinations.map((destination) => renderCode(destination)));

  return isAllow ? `every destination matches ${listed}` : `a destination matches ${listed}`;
}

const sourceNames: Readonly<Record<RuleSource, string>> = {
  owner: 'you',
  own_data: 'your own data',
  task: 'a task',
  outside: 'outside',
};

function renderSources(sources: readonly RuleSource[], isAllow: boolean): string {
  const listed = joinOr(sources.map((source) => sourceNames[source]));

  return isAllow
    ? `its content comes only from ${listed}`
    : `any of its content comes from ${listed}`;
}

function joinAnd(items: readonly string[]): string {
  return joinList(items, 'and');
}
