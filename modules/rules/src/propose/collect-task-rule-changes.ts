import { isDeepStrictEqual } from 'node:util';
import type { SubjectRef } from '@heynixie/kernel';
import { PLACE_LIST_NAME } from '../constants.ts';
import { isSiteKind } from '../match/is-site-kind.ts';
import { isNamed } from '../policy/is-named.ts';
import type { ConsentOptions } from '../policy/types.ts';
import type { MatchFields, PlaceReach, RuleBody, RuledAction, StoredRule } from '../types.ts';
import { buildTaskProbe } from './build-task-probe.ts';
import type { TaskOperation } from './build-task-probe.ts';
import { isMetBy } from './is-met-by.ts';
import { isPlacesDeny } from './is-places-deny.ts';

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

  // Operations that may still ask: a rule left as it is reads their arguments, places or condition,
  // they always ask, or no standing rule may cover them. A deny of places alone names none.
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
    action: buildTaskProbe(input, operation),
  }));

  const live = input.rules.filter(
    (rule): rule is StoredRule & { readonly body: RuleBody } => rule.body !== null,
  );

  const granted = input.reaches
    .map((reach) => ({ reach, grantable: collectGrantable(input, reach) }))
    .filter((one) => one.grantable.length > 0);

  const excepted = live.flatMap((rule): readonly TaskRuleChange[] => {
    const body = rule.body;

    if (body.ruling !== 'ask' || !isFixedRule(body)) {
      return [];
    }

    // An earlier yes to the task left exceptions here, which say nothing of a tool or a place it got since.
    const except = body.except ?? [];
    const own = except.filter((block) => isTaskBlock(block, input));
    const asking = { ...body, except: except.filter((block) => !own.includes(block)) };

    // an exception covers only what an added allow could: the task's own operations, within each reach
    const blocks = granted
      .filter((one) => one.grantable.some((probe) => isMetBy(asking, probe.action)))
      .map((one) =>
        buildTaskFields(
          input,
          one.grantable.map((probe) => probe.operation),
          one.reach,
        ),
      )
      .filter((block) => !own.some((stood) => isDeepStrictEqual(stood, block)));

    return blocks.length === 0
      ? []
      : [{ rule, body: { ...body, except: [...except, ...blocks] }, blocks: blocks.length }];
  });

  const added = granted.flatMap((one): readonly TaskRuleChange[] => {
    const reach = one.reach;
    const grantable = one.grantable;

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

  // A site among the places is named on the card, so there the yes covers what no standing rule may.
  const neverCovered = input.reaches.some((reach) => isNamedSites(reach))
    ? input.consent.alwaysAsk
    : [...input.consent.alwaysAsk, ...input.consent.neverStanding];

  return {
    changes: [...excepted, ...added],
    mayStillAsk: probes
      .filter(
        (probe) =>
          isNamed(neverCovered, probe.operation) ||
          live.some(
            (rule) =>
              rule.body.ruling !== 'allow' &&
              !isFixedRule(rule.body) &&
              !isPlacesDeny(rule.body) &&
              isMetBy(toFixedFields(rule.body), probe.action),
          ),
      )
      .map((probe) => probe.operation.operation),
    refused: probes
      .filter((probe) =>
        live.some(
          (rule) =>
            rule.body.ruling === 'deny' &&
            isFixedRule(rule.body) &&
            isMetBy(rule.body, probe.action),
        ),
      )
      .map((probe) => probe.operation.operation),
  };
}

interface TaskProbe {
  readonly operation: TaskOperation;
  readonly action: RuledAction;
}

// The operations that a yes covers within the reach, each with the effects that a rule for it may name.
// One that always asks is never among them, nor, outside a named site, one that no standing rule covers.
function collectGrantable(input: TaskRuleInput, reach: PlaceReach): readonly TaskProbe[] {
  const left = isNamedSites(reach)
    ? input.consent.alwaysAsk
    : [...input.consent.alwaysAsk, ...input.consent.neverStanding];

  return input.operations.flatMap((operation) => {
    const kept = pickGrantable(left, operation);

    return kept === null ? [] : [{ operation: kept, action: buildTaskProbe(input, kept) }];
  });
}

// Whether the card names each site in full, with no pattern, no list and no whole kind among them.
function isNamedSites(reach: PlaceReach): boolean {
  return (
    reach !== 'none' &&
    reach.every(
      (entry) =>
        isSiteKind(entry.kind) &&
        entry.in?.every((id) => !id.includes('*') && !PLACE_LIST_NAME.test(id)) === true,
    )
  );
}

function pickGrantable(left: readonly string[], operation: TaskOperation): TaskOperation | null {
  if (left.includes(operation.operation)) {
    return null;
  }

  const effects = operation.effects.filter((effect) => !left.includes(effect));

  return effects.length === 0 && operation.effects.length > 0 ? null : { ...operation, effects };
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

// Whether a yes to this task wrote the exception, whatever it lists by now.
function isTaskBlock(block: MatchFields, input: TaskRuleInput): boolean {
  const written = buildTaskFields(input, [], block.impact?.destinations ?? 'none');

  return isDeepStrictEqual({ ...block, effects: written.effects }, written);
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

    // A yes lets an action reach no place but those the card named, and never lets nixie do more.
    impact: { destinations: reach, widensAccess: false },
  };
}

function toEffects(operation: TaskOperation): string[] {
  return operation.effects.length === 0 ? [operation.operation] : [...operation.effects];
}

// An allow that covers every action of the operation for as long as it stands.
function isCoveringAllow(body: RuleBody, action: RuledAction): boolean {
  return (
    body.ruling === 'allow' &&
    isFixedRule(body) &&
    body.except === undefined &&
    body.expiresAtMs === undefined &&
    isMetBy(body, action)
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

  return isSiteReach(reach) ? ' at its sites' : ' at its other places';
}

function isSiteReach(reach: PlaceReach): boolean {
  return reach !== 'none' && reach.some((entry) => isSiteKind(entry.kind));
}

// Whether the rule lists every effect of the operation, wherever the action goes.
function isListing(body: RuleBody, action: RuledAction): boolean {
  const { impact: _impact, ...rest } = body;

  return isMetBy(rest, action);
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
