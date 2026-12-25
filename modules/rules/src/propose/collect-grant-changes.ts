import { isDeepStrictEqual } from 'node:util';
import type { SubjectRef } from '@heynixie/kernel';
import { NAME_MAX_CHARS } from '../constants.ts';
import { toSubjectNoun } from '../grant/to-subject-noun.ts';
import { matchRule } from '../match/match-rule.ts';
import { isNamed } from '../policy/is-named.ts';
import type { ConsentOptions } from '../policy/types.ts';
import type { MatchFields, RuleBody, RuledAction, StoredRule } from '../types.ts';

interface GrantedOperation {
  readonly operation: string;
  readonly effects: readonly string[];
}

export interface GrantChangeInput {
  readonly consent: Pick<ConsentOptions, 'alwaysAsk' | 'neverStanding'>;
  readonly rules: readonly StoredRule[];

  // the subject the rules are for, the subject type of one of its runs, and the actor its runs act as
  readonly subject: SubjectRef;
  readonly runType: string;
  readonly actorID: string;
  readonly operations: readonly GrantedOperation[];
  readonly atMs: number;
}

export interface GrantChange {
  // null for a new rule
  readonly rule: StoredRule | null;
  readonly body: RuleBody;
}

export interface GrantChanges {
  readonly changes: readonly GrantChange[];

  // Operations that may still ask: a rule left as it is reads their arguments, places or condition,
  // they always ask, or no standing rule may cover them.
  readonly mayStillAsk: readonly string[];

  // operations a deny refuses in every run, which a yes to the grant leaves refused
  readonly refused: readonly string[];
}

// A yes to a grant: an exception for the subject on each ask rule its runs always meet, and one allow
// that lists every operation no rule covers, each naming the subject and its run type. Denies and rules
// that read arguments, places or a condition keep deciding each action.
export function collectGrantChanges(input: GrantChangeInput): GrantChanges {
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

  // an exception covers only what the added allow could: the subject's own operations, inside nixie
  const grantFields: MatchFields = buildGrantFields(
    input,
    grantable.map((probe) => probe.operation),
  );

  const excepted = live.filter(
    (rule) =>
      rule.body.ruling === 'ask' &&
      isFixedRule(rule.body) &&
      grantable.some((probe) => isMatch(rule.body, probe.action)),
  );

  const uncovered = grantable.filter(
    (probe) =>
      !live.some(
        (rule) =>
          isCoveringAllow(rule.body, probe.action) ||
          (isGrantAllow(rule.body, input) && isMatch(rule.body, probe.action)),
      ),
  );

  return {
    changes: [
      ...excepted.map((rule) => ({
        rule,
        body: { ...rule.body, except: [...(rule.body.except ?? []), grantFields] },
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
      .filter(
        (probe) =>
          isNamed([...input.consent.alwaysAsk, ...input.consent.neverStanding], probe.operation) ||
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
function buildProbe(input: GrantChangeInput, operation: GrantedOperation): RuledAction {
  return {
    operation: operation.operation,
    actorID: input.actorID,
    effects: operation.effects,
    cause: [input.subject, { type: input.runType, id: '' }],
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
  operation: GrantedOperation,
): GrantedOperation | null {
  if (neverStanding.includes(operation.operation)) {
    return null;
  }

  const effects = operation.effects.filter((effect) => !neverStanding.includes(effect));

  return effects.length === 0 && operation.effects.length > 0 ? null : { ...operation, effects };
}

function buildGrantFields(
  input: GrantChangeInput,
  operations: readonly GrantedOperation[],
): MatchFields {
  return {
    effects: [...new Set(operations.flatMap((operation) => toEffects(operation)))],
    cause: [input.runType],
    subjects: [input.subject],

    // a yes never lets the subject's action reach a place outside nixie
    impact: { destinations: 'none' },
  };
}

function toEffects(operation: GrantedOperation): string[] {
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

// The allow a yes to this grant wrote, whatever it is called and lists by now.
function isGrantAllow(body: RuleBody, input: GrantChangeInput): boolean {
  const written = buildAllowRule(input, []);

  return isDeepStrictEqual({ ...body, name: written.name, effects: written.effects }, written);
}

function buildAllowRule(
  input: GrantChangeInput,
  operations: readonly GrantedOperation[],
): RuleBody {
  const name = `tools of the ${toSubjectNoun(input.subject.type)} ${input.subject.id}`;

  return {
    // an ID can be longer than a rule's name may be, and the name decides nothing
    name: name.slice(0, NAME_MAX_CHARS).trimEnd(),
    ruling: 'allow',
    ...buildGrantFields(input, operations),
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
