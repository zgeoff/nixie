import { isDeepStrictEqual } from 'node:util';
import type { SubjectRef } from '@heynixie/kernel';
import { matchRule } from '../match/match-rule.ts';
import type { MatchFields, RuleBody, RuledAction, StoredRule } from '../types.ts';

interface TaskOperation {
  readonly operation: string;
  readonly effects: readonly string[];
}

export interface TaskRuleInput {
  readonly rules: readonly StoredRule[];

  // the task's own subject, the subject type of one of its runs, and the actor its runs act as
  readonly task: SubjectRef;
  readonly runType: string;
  readonly actorID: string;
  readonly operations: readonly TaskOperation[];
  readonly atMs: number;
}

export interface TaskRuleChange {
  // null for a new rule
  readonly rule: StoredRule | null;
  readonly body: RuleBody;
}

export interface TaskRuleChanges {
  readonly changes: readonly TaskRuleChange[];

  // operations a rule left as it is may still ask about, by its arguments, places or condition
  readonly mayStillAsk: readonly string[];

  // operations a deny refuses in every run, which a yes to the task leaves refused
  readonly refused: readonly string[];
}

// A yes to a task: an exception for the task on each ask rule its runs always meet, and one allow that
// lists every operation no rule covers, each naming the task's subject and run type. Denies and rules that
// read arguments, places or a condition keep deciding each action.
export function collectTaskRuleChanges(input: TaskRuleInput): TaskRuleChanges {
  const probes = input.operations.map((operation) => ({
    operation,
    action: buildProbe(input, operation),
  }));

  const live = input.rules.filter(
    (rule): rule is StoredRule & { readonly body: RuleBody } => rule.body !== null,
  );

  // an exception covers only what the added allow could: the task's own operations, inside nixie
  const taskFields: MatchFields = buildTaskFields(input, input.operations);

  const excepted = live.filter(
    (rule) =>
      rule.body.ruling === 'ask' &&
      isFixedRule(rule.body) &&
      probes.some((probe) => isMatch(rule.body, probe.action)),
  );

  const uncovered = probes.filter(
    (probe) =>
      !live.some(
        (rule) =>
          isCoveringAllow(rule.body, probe.action) ||
          (isTaskAllow(rule.body, input) && isMatch(rule.body, probe.action)),
      ),
  );

  return {
    changes: [
      ...excepted.map((rule) => ({
        rule,
        body: { ...rule.body, except: [...(rule.body.except ?? []), taskFields] },
      })),
      ...(uncovered.length === 0
        ? []
        : [
            {
              rule: null,
              body: buildAllowRule(
                input,
                uncovered.map((probe) => probe.operation),
              ),
            },
          ]),
    ],
    mayStillAsk: probes
      .filter((probe) =>
        live.some(
          (rule) =>
            rule.body.ruling !== 'allow' &&
            !isFixedRule(rule.body) &&
            isMatch(toFixedFields(rule.body), probe.action),
        ),
      )
      .map((probe) => probe.operation.operation),
    refused: probes
      .filter((probe) =>
        live.some(
          (rule) =>
            rule.body.ruling === 'deny' &&
            isFixedRule(rule.body) &&
            isMatch(rule.body, probe.action),
        ),
      )
      .map((probe) => probe.operation.operation),
  };
}

// A run's action with no arguments and no places, so a rule that reads them shows as one that may
// still ask.
function buildProbe(input: TaskRuleInput, operation: TaskOperation): RuledAction {
  return {
    operation: operation.operation,
    actorID: input.actorID,
    effects: operation.effects,
    cause: [input.task, { type: input.runType, id: '' }],
    impact: {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
      contacts: [],
    },
    input: {},
    contentArgs: 'all',
    atMs: input.atMs,
    zone: 'UTC',
  };
}

function buildTaskFields(input: TaskRuleInput, operations: readonly TaskOperation[]): MatchFields {
  return {
    effects: [...new Set(operations.flatMap((operation) => toEffects(operation)))],
    cause: [input.runType],
    subjects: [input.task],

    // a task's yes never lets its action reach a place outside nixie
    impact: { destinations: 'none' },
  };
}

function toEffects(operation: TaskOperation): string[] {
  return operation.effects.length === 0 ? [operation.operation] : [...operation.effects];
}

// A rule whose match reads only effects, causes, subjects and actors, so whether it meets a run's
// action never depends on that action's arguments, places, impact, what it uses or a condition.
function isFixedRule(body: RuleBody): boolean {
  return (
    body.condition === undefined &&
    body.checks === undefined &&
    body.impact === undefined &&
    body.uses === undefined
  );
}

function isMatch(body: RuleBody, action: RuledAction): boolean {
  return (
    matchRule(body, action, {
      condition: { ...action, args: {}, actor: action.actorID, cause: [], destinations: [] },
    }) === 'match'
  );
}

// An allow that covers every action of the operation for as long as it stands.
function isCoveringAllow(body: RuleBody, action: RuledAction): boolean {
  return (
    body.ruling === 'allow' &&
    isFixedRule(body) &&
    body.except === undefined &&
    body.expiresAtMs === undefined &&
    isMatch(body, action)
  );
}

// The allow a yes to this task wrote, whatever it is called and lists by now.
function isTaskAllow(body: RuleBody, input: TaskRuleInput): boolean {
  const written = buildAllowRule(input, []);

  return isDeepStrictEqual({ ...body, name: written.name, effects: written.effects }, written);
}

function buildAllowRule(input: TaskRuleInput, operations: readonly TaskOperation[]): RuleBody {
  return {
    name: `tools of the task ${input.task.id}`,
    ruling: 'allow',
    ...buildTaskFields(input, operations),
  };
}

function toFixedFields(body: RuleBody): RuleBody {
  return {
    name: body.name,
    ruling: 'ask',
    ...(body.effects === undefined ? {} : { effects: body.effects }),
    ...(body.cause === undefined ? {} : { cause: body.cause }),
    ...(body.subjects === undefined ? {} : { subjects: body.subjects }),
    ...(body.actors === undefined ? {} : { actors: body.actors }),
  };
}
