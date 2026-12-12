import type { Effect, Rule, RuleCall } from '../types';
import { isRuleMatch } from './is-rule-match';

export interface TaskTool {
  readonly name: string;
  readonly effects: readonly Effect[];
}

export interface TaskRuleInput {
  // the rules in force
  readonly rules: readonly Rule[];

  // the task definition's ID
  readonly task: string;

  // the task's tools, each with the effects it holds under the policy in force
  readonly tools: readonly TaskTool[];

  // epoch milliseconds
  readonly at: number;
}

// An added rule has no ID until the caller draws one, so its `after` holds an empty ID.
export interface TaskRuleChange {
  readonly ruleID: string | null;
  readonly before: Rule | null;
  readonly after: Rule;
}

// Why a tool's call may still ask once every change applies: an ask rule that the changes leave
// as it is could catch it.
export type TaskRuleAskReason = 'ask_rule';

export interface TaskRuleAsk {
  readonly tool: string;
  readonly reason: TaskRuleAskReason;
}

export interface TaskRuleChanges {
  readonly changes: readonly TaskRuleChange[];
  readonly mayStillAsk: readonly TaskRuleAsk[];
}

// Each tool is probed with no arguments, destinations or sources, so a rule whose match depends on
// them keeps deciding each call, and the tool is listed as one that may still ask.
export function collectTaskRuleChanges(input: TaskRuleInput): TaskRuleChanges {
  const probes = input.tools.map((tool) => ({ tool, call: buildProbe(input, tool) }));
  const asks = input.rules.filter((rule) => rule.outcome === 'ask');

  const excepted = asks.filter(
    (rule) => isFixedAskRule(rule) && probes.some((probe) => isRuleMatch(rule, probe.call)),
  );

  const allows = probes.flatMap((probe) =>
    input.rules.some((rule) => isCoveringAllow(rule, probe.call))
      ? []
      : [buildAllowRule(input.task, probe.tool)],
  );

  const changes: TaskRuleChange[] = [
    ...excepted.map((rule) => ({
      ruleID: rule.id,
      before: rule,
      after: { ...rule, except: [...(rule.except ?? []), { tasks: [input.task] }] },
    })),
    ...allows.map((rule) => ({ ruleID: null, before: null, after: rule })),
  ];

  return {
    changes,
    mayStillAsk: collectAsks(probes, asks),
  };
}

function buildProbe(input: TaskRuleInput, tool: TaskTool): RuleCall {
  return {
    tool: tool.name,
    effects: tool.effects,
    context: 'task',
    task: input.task,
    args: {},
    contentArgs: [],
    destinations: [],
    sources: [],
    at: input.at,
  };
}

// An ask rule whose match reads only the tool, the effects, the context, the task and the expiry,
// so whether it catches a call of the task never depends on the call's arguments.
function isFixedAskRule(rule: Rule): boolean {
  return (
    rule.cel === undefined &&
    rule.checks === undefined &&
    rule.destinations === undefined &&
    rule.sources === undefined &&
    rule.vaultGroups === undefined
  );
}

// An allow rule that covers every call of the tool for as long as it stands: one with checks,
// destinations, sources, a condition, an exception or an expiry covers only some of them.
function isCoveringAllow(rule: Rule, call: RuleCall): boolean {
  return (
    rule.outcome === 'allow' &&
    isFixedAskRule(rule) &&
    rule.except === undefined &&
    rule.expires === undefined &&
    isRuleMatch(rule, call)
  );
}

function buildAllowRule(task: string, tool: TaskTool): Rule {
  return {
    id: '',
    outcome: 'allow',
    contexts: ['task'],
    tasks: [task],
    tools: [tool.name],
    ...(tool.effects.length === 0 ? {} : { effects: [...tool.effects] }),

    // the destinations that the job's definition lists, and none at all
    destinations: ['@task'],
  };
}

function collectAsks(
  probes: readonly { readonly tool: TaskTool; readonly call: RuleCall }[],
  asks: readonly Rule[],
): readonly TaskRuleAsk[] {
  return probes
    .filter((probe) =>
      asks.some(
        (rule) =>
          isVariantNamed(rule, probe.tool.name) ||
          (!isFixedAskRule(rule) && isRuleMatch(toFixedFields(rule), probe.call)),
      ),
    )
    .map((probe) => ({ tool: probe.tool.name, reason: 'ask_rule' }));
}

// A rule that names a variant of the tool, such as `files.delete/trash`, meets only some of the
// tool's calls, which a probe of the bare name never shows.
function isVariantNamed(rule: Rule, tool: string): boolean {
  return (rule.tools ?? []).some((pattern) => pattern.startsWith(`${tool}/`));
}

// The rule with only the fields that a probe can decide, so a rule that depends on a call's
// arguments, destinations, sources or a condition shows whether it could meet the tool at all.
function toFixedFields(rule: Rule): Rule {
  return {
    id: rule.id,
    outcome: rule.outcome,
    ...(rule.tools === undefined ? {} : { tools: rule.tools }),
    ...(rule.effects === undefined ? {} : { effects: rule.effects }),
    ...(rule.contexts === undefined ? {} : { contexts: rule.contexts }),
    ...(rule.tasks === undefined ? {} : { tasks: rule.tasks }),
  };
}
