import { match } from 'ts-pattern';
import type { Rule, RuleCheck, RuleContext, RuleExceptBlock, RuleSource } from '../types';
import { ruleContexts } from './rule-contexts';
import type { RuleGroupNames } from './rule-group-names';

export function renderRule(rule: Rule, groupNames?: RuleGroupNames, ownerName?: string): string {
  const isAllow = rule.outcome === 'allow';

  const lead = match(rule.outcome)
    .with('allow', () => '**Allow**')
    .with('ask', () => '**Ask** before')
    .with('deny', () => '**Deny**')
    .exhaustive();

  const subject =
    rule.tools === undefined ? 'a call' : joinOr(rule.tools.map((tool) => renderTool(tool)));

  const conditions = renderConditions(rule, isAllow, groupNames, ownerName);
  const when = conditions.length === 0 ? '' : ` when ${joinAnd(conditions)}`;
  const until = rule.expires === undefined ? '' : `, until ${rule.expires}`;
  const cel = rule.cel === undefined ? '' : ', when its condition holds';

  // A block reads its lists the opposite way to its rule, so each block renders with the other
  // outcome's words.
  const except =
    rule.except === undefined
      ? ''
      : `, except when ${joinOr(rule.except.map((block) => renderBlock(block, !isAllow, groupNames, ownerName)))}`;

  return `${lead} ${subject}${when}${until}${cel}${except}.`;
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

function renderConditions(
  fields: RuleExceptBlock,
  isAllow: boolean,
  groupNames: RuleGroupNames | undefined,
  ownerName?: string,
): string[] {
  return [
    ...(fields.effects === undefined ? [] : [renderEffects(fields.effects, isAllow)]),
    ...(fields.contexts === undefined ? [] : [renderContexts(fields.contexts)]),
    ...(fields.tasks === undefined
      ? []
      : [
          `it runs as a task of the definition ${joinOr(fields.tasks.map((task) => renderCode(task)))}`,
        ]),
    ...(fields.checks ?? []).map((check) => renderCheck(check)),
    ...(fields.destinations === undefined
      ? []
      : [renderDestinations(fields.destinations, isAllow, ownerName)]),
    ...(fields.sources === undefined ? [] : [renderSources(fields.sources, isAllow, ownerName)]),
    ...(fields.vaultGroups === undefined
      ? []
      : [
          `the entry sits in the vault group ${joinOr(fields.vaultGroups.map((group) => renderCode(groupNames?.get(group) ?? group)))}`,
        ]),
  ];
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

function renderDestinations(
  destinations: readonly string[],
  isAllow: boolean,
  ownerName?: string,
): string {
  const listed = joinOr(
    destinations.map((destination) => renderDestination(destination, ownerName)),
  );

  return isAllow ? `every destination matches ${listed}` : `a destination matches ${listed}`;
}

const keywordWords: Readonly<Record<string, string>> = {
  '@known': 'a place you know',
  '@owner': 'one of your own',
  '@assistant': "your assistant's mailbox",
  '@self': 'one of your own',
  '@task': 'a destination of the task',
};

// A keyword in words, and a pattern as code.
function renderDestination(destination: string, ownerName?: string): string {
  if (ownerName !== undefined) {
    if (destination === '@known') {
      return `a place ${ownerName} knows`;
    }

    if (destination === '@owner' || destination === '@self') {
      return `one of ${ownerName}’s own places`;
    }

    if (destination === '@assistant') {
      return 'your own mailbox';
    }
  }

  return keywordWords[destination] ?? `\`${destination}\``;
}

const sourceNames: Readonly<Record<RuleSource, string>> = {
  owner: 'you',
  own_data: 'your own data',
  task: 'a task',
  outside: 'outside',
};

function renderSources(
  sources: readonly RuleSource[],
  isAllow: boolean,
  ownerName?: string,
): string {
  const names =
    ownerName === undefined
      ? sourceNames
      : { ...sourceNames, owner: ownerName, own_data: `${ownerName}’s own data` };

  const listed = joinOr(sources.map((source) => names[source]));

  return isAllow
    ? `its content comes only from ${listed}`
    : `any of its content comes from ${listed}`;
}

function joinAnd(items: readonly string[]): string {
  return joinList(items, 'and');
}

function renderBlock(
  block: RuleExceptBlock,
  isAllow: boolean,
  groupNames: RuleGroupNames | undefined,
  ownerName?: string,
): string {
  const tools =
    block.tools === undefined
      ? []
      : [`the tool is ${joinOr(block.tools.map((tool) => renderTool(tool)))}`];

  return joinAnd([...tools, ...renderConditions(block, isAllow, groupNames, ownerName)]);
}
