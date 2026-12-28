import { isDeepStrictEqual } from 'node:util';
import type { SubjectRef } from '@heynixie/kernel';
import { NAME_MAX_CHARS } from '../constants.ts';
import { toSubjectNoun } from '../grant/to-subject-noun.ts';
import { isFieldsMatch } from '../match/is-fields-match.ts';
import { isSiteKind } from '../match/is-site-kind.ts';
import { isNamed } from '../policy/is-named.ts';
import type { ConsentOptions } from '../policy/types.ts';
import type { MatchFields, PlaceReach, RuleBody, RuledAction, StoredRule } from '../types.ts';
import { buildGrantProbe } from './build-grant-probe.ts';
import type { GrantedOperation } from './build-grant-probe.ts';
import { isMetBy } from './is-met-by.ts';
import { isPlacesDeny } from './is-places-deny.ts';

export interface GrantChangeInput {
  readonly consent: Pick<ConsentOptions, 'alwaysAsk' | 'neverStanding'>;
  readonly rules: readonly StoredRule[];

  // the subject the rules are for, the subject type of one of its runs, and the actor its runs act as
  readonly subject: SubjectRef;
  readonly runType: string;
  readonly actorID: string;
  readonly operations: readonly GrantedOperation[];

  // each reach that a yes covers, which gets rules of its own
  readonly reaches: readonly PlaceReach[];
  readonly mayRefuseAtPlace?: readonly string[];
  readonly atMs: number;
}

export interface GrantChange {
  // null for a new rule
  readonly rule: StoredRule | null;
  readonly body: RuleBody;

  // how many except blocks it adds at the end of the rule, which is none for a new one
  readonly blocks: number;
}

// The first reason a grant may leave a call subject to a question or a refusal.
export type AskReason = 'always-asks' | 'never-standing' | 'ask-rule' | 'deny-rule';

export interface AskingOperation {
  readonly operation: string;
  readonly reason: AskReason;
}

export interface GrantChanges {
  readonly changes: readonly GrantChange[];

  // Each operation that may still ask, with the first reason that holds.
  readonly mayStillAsk: readonly AskingOperation[];

  // operations a deny refuses in every run, which a yes to the grant leaves refused
  readonly refused: readonly string[];
}

// A yes to a grant: exceptions for the subject on each ask rule its runs always meet, and for each reach
// one allow that lists every operation no rule covers, each naming the subject and its run type. Denies
// and rules that read arguments, places or a condition keep deciding each action.
export function collectGrantChanges(input: GrantChangeInput): GrantChanges {
  const probes = input.operations.map((operation) => ({
    operation,
    action: buildGrantProbe(input, operation),
  }));

  const live = input.rules.filter(
    (rule): rule is StoredRule & { readonly body: RuleBody } => rule.body !== null,
  );

  const granted = input.reaches
    .map((reach) => ({ reach, grantable: collectGrantable(input, reach) }))
    .filter((one) => one.grantable.length > 0);

  const excepted = live.flatMap((rule): readonly GrantChange[] => {
    const body = rule.body;

    if (body.ruling !== 'ask' || !isFixedAsk(body)) {
      return [];
    }

    // An earlier yes left exceptions here, which say nothing of a tool or a place it got since.
    const except = body.except ?? [];
    const own = except.filter((block) => isGrantBlock(block, input));
    const asking = { ...body, except: except.filter((block) => !own.includes(block)) };

    // an exception covers only what an added allow could: the subject's own operations, in each reach
    const blocks = granted
      .filter((one) => one.grantable.some((probe) => isMetBy(asking, probe.action)))
      .map((one) =>
        buildGrantFields(
          input,
          one.grantable.map((probe) => probe.operation),
          one.reach,
        ),
      )
      .filter((block) => !own.some((stood) => isSameGrant(stood, block)));

    return blocks.length === 0
      ? []
      : [{ rule, body: { ...body, except: [...except, ...blocks] }, blocks: blocks.length }];
  });

  const added = granted.flatMap((one): readonly GrantChange[] => {
    const uncovered = one.grantable.filter(
      (probe) =>
        !live.some(
          (rule) =>
            isCoveringAllow(rule.body, probe.action) ||
            (isGrantAllow(rule.body, input, one.reach) && isListing(rule.body, probe.action)),
        ),
    );

    const operations = uncovered.map((probe) => probe.operation);

    return operations.length === 0
      ? []
      : [{ rule: null, body: buildAllowRule(input, operations, one.reach), blocks: 0 }];
  });

  // The yes covers at the subject's places what no standing rule may.
  const neverCovered = input.reaches.some((reach) => reach !== 'none')
    ? input.consent.alwaysAsk
    : [...input.consent.alwaysAsk, ...input.consent.neverStanding];

  return {
    changes: [...excepted, ...added],
    mayStillAsk: probes.flatMap((probe) => {
      const reading = live.filter(
        (rule) =>
          (rule.body.ruling === 'deny'
            ? !isCertainDeny(rule.body, probe.action)
            : rule.body.ruling === 'ask' && !isFixedAsk(rule.body)) &&
          !isPlacesDeny(rule.body) &&
          (rule.body.expiresAtMs === undefined || rule.body.expiresAtMs > input.atMs) &&
          isMetBy(toFixedFields(rule.body), probe.action) &&
          !isExcepted(rule.body, probe.action),
      );

      const reasons: readonly (readonly [AskReason, boolean])[] = [
        ['always-asks', isNamed(input.consent.alwaysAsk, probe.operation)],
        ['never-standing', isNamed(neverCovered, probe.operation)],
        ['ask-rule', reading.some((rule) => rule.body.ruling === 'ask')],
        [
          'deny-rule',
          reading.some((rule) => rule.body.ruling === 'deny') ||
            input.mayRefuseAtPlace?.includes(probe.operation.operation) === true,
        ],
      ];

      const first = reasons.find(([, holds]) => holds);

      return first === undefined
        ? []
        : [{ operation: probe.operation.operation, reason: first[0] }];
    }),
    refused: probes
      .filter((probe) => live.some((rule) => isCertainDeny(rule.body, probe.action)))
      .map((probe) => probe.operation.operation),
  };
}

interface GrantProbe {
  readonly operation: GrantedOperation;
  readonly action: RuledAction;
}

// The operations that a yes covers within the reach, each with the effects that a rule for it may name.
// One that always asks is never among them, nor, inside nixie, one that no standing rule covers.
function collectGrantable(input: GrantChangeInput, reach: PlaceReach): readonly GrantProbe[] {
  const left =
    reach === 'none'
      ? [...input.consent.alwaysAsk, ...input.consent.neverStanding]
      : input.consent.alwaysAsk;

  return input.operations.flatMap((operation) => {
    const kept = pickGrantable(left, operation);

    return kept === null ? [] : [{ operation: kept, action: buildGrantProbe(input, kept) }];
  });
}

function pickGrantable(
  left: readonly string[],
  operation: GrantedOperation,
): GrantedOperation | null {
  if (left.includes(operation.operation)) {
    return null;
  }

  const effects = operation.effects.filter((effect) => !left.includes(effect));

  return effects.length === 0 && operation.effects.length > 0 ? null : { ...operation, effects };
}

function isFixedAsk(body: RuleBody): boolean {
  return (
    body.condition === undefined &&
    isFixedFields(body) &&
    (body.except ?? []).every((block) => {
      const subject = block.subjects?.[0];
      const runType = block.cause?.[0];

      return (
        isFixedFields(block) ||
        (subject !== undefined &&
          runType !== undefined &&
          isGrantBlock(block, { subject, runType }))
      );
    })
  );
}

function isFixedFields(fields: MatchFields): boolean {
  return fields.checks === undefined && fields.impact === undefined && fields.uses === undefined;
}

// Whether a yes to this grant wrote the exception, whatever it lists by now.
function isGrantBlock(
  block: MatchFields,
  input: Pick<GrantChangeInput, 'subject' | 'runType'>,
): boolean {
  const written = buildGrantFields(input, [], block.impact?.destinations ?? 'none');

  return (
    block.effects !== undefined &&
    isDeepStrictEqual({ ...block, effects: written.effects }, written)
  );
}

function buildGrantFields(
  input: Pick<GrantChangeInput, 'subject' | 'runType'>,
  operations: readonly GrantedOperation[],
  reach: PlaceReach,
): MatchFields {
  return {
    effects: [...new Set(operations.flatMap((operation) => toEffects(operation)))],
    cause: [input.runType],
    subjects: [input.subject],

    // A yes lets an action reach no place but those the card named, and never lets nixie do more.
    impact: { destinations: reach, widensAccess: false },
  };
}

function toEffects(operation: GrantedOperation): string[] {
  return operation.effects.length === 0 ? [operation.operation] : [...operation.effects];
}

function isSameGrant(left: MatchFields | RuleBody, right: MatchFields | RuleBody): boolean {
  return isDeepStrictEqual(toComparableFields(left), toComparableFields(right));
}

function toComparableFields(fields: MatchFields): MatchFields {
  const places = fields.impact?.destinations;

  if (places === undefined || places === 'none') {
    return fields;
  }

  const destinations = places
    .filter((entry) => entry.kind !== 'payment-frame')
    .map((entry) => toComparableEntry(entry))
    .toSorted((left, right) => left.kind.localeCompare(right.kind));

  return { ...fields, impact: { ...fields.impact, destinations } };
}

function toComparableEntry(entry: Exclude<PlaceReach, 'none'>[number]) {
  return entry.in === undefined ? entry : { ...entry, in: entry.in.toSorted() };
}

// An allow that covers every action of the operation for as long as it stands.
function isCoveringAllow(body: RuleBody, action: RuledAction): boolean {
  return (
    body.ruling === 'allow' &&
    body.condition === undefined &&
    isFixedFields(body) &&
    body.except === undefined &&
    body.expiresAtMs === undefined &&
    isMetBy(body, action)
  );
}

// The allow a yes to this grant wrote for the reach, whatever it is called and lists by now.
function isGrantAllow(body: RuleBody, input: GrantChangeInput, reach: PlaceReach): boolean {
  const written = buildAllowRule(input, [], reach);

  return isSameGrant({ ...body, name: written.name, effects: written.effects }, written);
}

function buildAllowRule(
  input: GrantChangeInput,
  operations: readonly GrantedOperation[],
  reach: PlaceReach,
): RuleBody {
  const words = pickReachWords(reach);
  const name = `tools of the ${toSubjectNoun(input.subject.type)} ${input.subject.id}`;

  return {
    // an ID can be longer than a rule's name may be, and the name decides nothing
    name: `${name.slice(0, NAME_MAX_CHARS - words.length).trimEnd()}${words}`,
    ruling: 'allow',
    ...buildGrantFields(input, operations, reach),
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

  return isMetBy(rest, action);
}

// A call can select just one of the effects its operation declares.
function isCertainDeny(body: RuleBody, action: RuledAction): boolean {
  return (
    body.ruling === 'deny' &&
    body.expiresAtMs === undefined &&
    body.condition === undefined &&
    isFixedFields(body) &&
    (body.except ?? []).every((block) => isFixedFields(block)) &&
    isMetBy(body, action) &&
    action.effects.every((effect) => isMetBy(body, { ...action, effects: [effect] }))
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

// Whether an exception of the rule covers every action of the operation.
function isExcepted(body: RuleBody, action: RuledAction): boolean {
  return (body.except ?? []).some(
    (block) => isFixedFields(block) && isFieldsMatch(block, action, true),
  );
}
