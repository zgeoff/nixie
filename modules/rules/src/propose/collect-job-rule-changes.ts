import { isDeepStrictEqual } from 'node:util';
import type { SubjectRef } from '@heynixie/kernel';
import { matchRule } from '../match/match-rule.ts';
import type { MatchFields, RuleBody, RuledAction, StoredRule } from '../types.ts';

interface JobOperation {
  readonly operation: string;
  readonly effects: readonly string[];
}

export interface JobRuleInput {
  readonly rules: readonly StoredRule[];

  // the job's own subject, the subject type of one of its runs, and the actor its runs act as
  readonly job: SubjectRef;
  readonly runType: string;
  readonly actorID: string;
  readonly operations: readonly JobOperation[];
  readonly atMs: number;
}

interface JobRuleChange {
  // null for a new rule
  readonly rule: StoredRule | null;
  readonly body: RuleBody;
}

export interface JobRuleChanges {
  readonly changes: readonly JobRuleChange[];

  // operations a rule left as it is may still ask about, by its arguments, places or condition
  readonly mayStillAsk: readonly string[];

  // operations a deny refuses in every run, which a yes to the job leaves refused
  readonly refused: readonly string[];
}

// A yes to a job: an exception for the job on each ask rule its runs always meet, and an allow for
// each operation no rule covers, each naming the job's subject and run type. Denies and rules that
// read arguments, places or a condition keep deciding each action.
export function collectJobRuleChanges(input: JobRuleInput): JobRuleChanges {
  const probes = input.operations.map((operation) => ({
    operation,
    action: buildProbe(input, operation),
  }));

  const live = input.rules.filter(
    (rule): rule is StoredRule & { readonly body: RuleBody } => rule.body !== null,
  );

  // an exception covers only the job's own operations, never the rule's other actions
  const jobFields: MatchFields = {
    effects: [...new Set(input.operations.flatMap((operation) => toEffects(operation)))],
    cause: [input.runType],
    subjects: [input.job],
  };

  const excepted = live.filter(
    (rule) =>
      rule.body.ruling === 'ask' &&
      isFixedRule(rule.body) &&
      probes.some((probe) => isMatch(rule.body, probe.action)),
  );

  const allows = probes.filter(
    (probe) =>
      !live.some(
        (rule) =>
          isCoveringAllow(rule.body, probe.action) ||
          isDeepStrictEqual(rule.body, buildAllowRule(input, probe.operation)),
      ),
  );

  return {
    changes: [
      ...excepted.map((rule) => ({
        rule,
        body: { ...rule.body, except: [...(rule.body.except ?? []), jobFields] },
      })),
      ...allows.map((probe) => ({
        rule: null,
        body: buildAllowRule(input, probe.operation),
      })),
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
function buildProbe(input: JobRuleInput, operation: JobOperation): RuledAction {
  return {
    operation: operation.operation,
    actorID: input.actorID,
    effects: operation.effects,
    cause: [input.job, { type: input.runType, id: '' }],
    impact: { changesData: true, undoable: false, widensAccess: false, destinations: [] },
    input: {},
    contentArgs: 'all',
    atMs: input.atMs,
    zone: 'UTC',
  };
}

function toEffects(operation: JobOperation): string[] {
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

function buildAllowRule(input: JobRuleInput, operation: JobOperation): RuleBody {
  return {
    name: `${operation.operation} in the job ${input.job.id}`,
    ruling: 'allow',
    effects: toEffects(operation),
    cause: [input.runType],
    subjects: [input.job],

    // a job's yes never lets its action reach a place outside nixie
    impact: { destinations: 'none' },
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
