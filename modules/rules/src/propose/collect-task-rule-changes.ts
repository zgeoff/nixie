import { isDeepStrictEqual } from 'node:util';
import type { SubjectRef } from '@heynixie/kernel';
import { isSiteKind } from '../match/is-site-kind.ts';
import { matchRule } from '../match/match-rule.ts';
import { isNamed } from '../policy/is-named.ts';
import type { ConsentOptions } from '../policy/types.ts';
import type { MatchFields, PlaceReach, RuleBody, RuledAction, StoredRule } from '../types.ts';

interface TaskOperation {
  readonly operation: string;
  readonly effects: readonly string[];
}

export interface TaskRuleInput {
  readonly consent: Pick<ConsentOptions, 'alwaysAsk' | 'neverStanding'>;
  readonly rules: readonly StoredRule[];

  // the task's own subject, the subject type of one of its runs, and the actor its runs act as
  readonly task: SubjectRef;
  readonly runType: string;
  readonly actorID: string;
  readonly operations: readonly TaskOperation[];

  // each reach that a yes covers, which gets rules of its own
  readonly reaches: readonly PlaceReach[];
  readonly atMs: number;
}

export interface TaskRuleChange {
  // null for a new rule
  readonly rule: StoredRule | null;
  readonly body: RuleBody;

  // how many except blocks it adds at the end of the rule, which is none for a new one
  readonly blocks: number;
}

export interface TaskRuleChanges {
  readonly changes: readonly TaskRuleChange[];

  // Operations that may still ask: a rule left as it is reads their arguments, impact or condition, they
  // always ask, or no standing rule may cover them. A deny of places alone, such as the ones you blocked,
  // isn't named here, because it says nothing about the operation itself.
  readonly mayStillAsk: readonly string[];

  // operations a deny refuses in every run, which a yes to the task leaves refused
  readonly refused: readonly string[];
}

// A yes to a task: exceptions for the task on each ask rule its runs always meet, and for each reach one
// allow that lists every operation no rule covers, each naming the task's subject and run type. Denies and rules that
// read arguments, places or a condition keep deciding each action.
export function collectTaskRuleChanges(input: TaskRuleInput): TaskRuleChanges {
  const probes = input.operations.map((operation) => ({
    operation,
    action: buildProbe(input, operation),
  }));

  const live = input.rules.filter(
    (rule): rule is StoredRule & { readonly body: RuleBody } => rule.body !== null,
  );

  const grantable = probes.flatMap((probe) => {
    const operation = pickGrantable(input.consent.neverStanding, probe.operation);

    return operation === null ? [] : [{ operation, action: buildProbe(input, operation) }];
  });

  // an exception covers only what an added allow could: the task's own operations, within each reach
  const blocks = input.reaches.map((reach) =>
    buildTaskFields(
      input,
      grantable.map((probe) => probe.operation),
      reach,
    ),
  );

  const excepted = live.filter(
    (rule) =>
      rule.body.ruling === 'ask' &&
      isFixedRule(rule.body) &&
      grantable.some((probe) => isMatch(rule.body, probe.action)),
  );

  const added = input.reaches.flatMap((reach): readonly TaskRuleChange[] => {
    const uncovered = grantable.filter(
      (probe) =>
        !live.some(
          (rule) =>
            isCoveringAllow(rule.body, probe.action) ||
            (isTaskAllow(rule.body, input, reach) && isListing(rule.body, probe.action)),
        ),
    );

    const operations = uncovered.map((probe) => probe.operation);

    return operations.length === 0
      ? []
      : [{ rule: null, body: buildAllowRule(input, operations, reach), blocks: 0 }];
  });

  return {
    changes: [
      ...excepted.map((rule) => ({
        rule,
        body: { ...rule.body, except: [...(rule.body.except ?? []), ...blocks] },
        blocks: blocks.length,
      })),
      ...added,
    ],
    mayStillAsk: probes
      .filter(
        (probe) =>
          isNamed([...input.consent.alwaysAsk, ...input.consent.neverStanding], probe.operation) ||
          live.some(
            (rule) =>
              rule.body.ruling !== 'allow' &&
              !isFixedRule(rule.body) &&
              !isPlaceDeny(rule.body) &&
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

// The operation with the effects that a standing rule may cover, or null when none may.
function pickGrantable(
  neverStanding: readonly string[],
  operation: TaskOperation,
): TaskOperation | null {
  if (neverStanding.includes(operation.operation)) {
    return null;
  }

  const effects = operation.effects.filter((effect) => !neverStanding.includes(effect));

  return effects.length === 0 && operation.effects.length > 0 ? null : { ...operation, effects };
}

function buildTaskFields(
  input: TaskRuleInput,
  operations: readonly TaskOperation[],
  reach: PlaceReach,
): MatchFields {
  return {
    effects: [...new Set(operations.flatMap((operation) => toEffects(operation)))],
    cause: [input.runType],
    subjects: [input.task],

    // a task's yes lets its action reach no place but those the card named
    impact: { destinations: reach },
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

// The allow a yes to this task wrote for the reach, whatever it is called and lists by now.
function isTaskAllow(body: RuleBody, input: TaskRuleInput, reach: PlaceReach): boolean {
  const written = buildAllowRule(input, [], reach);

  return isDeepStrictEqual({ ...body, name: written.name, effects: written.effects }, written);
}

function buildAllowRule(
  input: TaskRuleInput,
  operations: readonly TaskOperation[],
  reach: PlaceReach,
): RuleBody {
  return {
    name: `tools of the task ${input.task.id}${pickReachWords(reach)}`,
    ruling: 'allow',
    ...buildTaskFields(input, operations, reach),
  };
}

function pickReachWords(reach: PlaceReach): string {
  if (reach === 'none') {
    return '';
  }

  return reach.some((entry) => isSiteKind(entry.kind)) ? ' at its sites' : ' at its other places';
}

// Whether the rule lists every effect of the operation, wherever the action goes.
function isListing(body: RuleBody, action: RuledAction): boolean {
  const { impact: _impact, ...rest } = body;

  return isMatch(rest, action);
}

// A deny that names places alone refuses an action by where it goes, and stops nothing that stays inside
// nixie. So it says nothing about what a run may still ask. A deny on 'none' stops what stays inside.
function isPlaceDeny(body: RuleBody): boolean {
  return (
    body.ruling === 'deny' &&
    body.impact?.destinations !== undefined &&
    body.impact.destinations !== 'none' &&
    isFixedRule({ ...body, impact: undefined })
  );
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
