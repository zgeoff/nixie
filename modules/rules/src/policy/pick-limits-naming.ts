import { match } from 'ts-pattern';
import { checkCondition } from '../condition/check-condition.ts';
import { evaluateCondition } from '../condition/evaluate-condition.ts';
import type { ConditionView, Subject } from '../condition/types.ts';
import type { ListedRule, MatchFields, RuleBody } from '../types.ts';

// Each rule in force that asks or refuses by naming the actor, and holds a new actor that the actor's
// rules bind. Each is worded as it holds that one, with no actors.
export function pickLimitsNaming(
  rules: readonly Pick<ListedRule, 'body'>[],
  actorID: string,
  nowMs: number,
): RuleBody[] {
  return rules.flatMap((rule) => {
    const limit = rule.body === null ? null : pickLimit(rule.body, actorID, nowMs);

    return limit === null ? [] : [limit];
  });
}

// Stands for the actor that no rule names yet, so no condition compares with it.
const NEW_ACTOR = '\u{0}new';

// The policy checks a new actor by its own name and by the named actor's, and either match holds it.
function pickLimit(body: RuleBody, actorID: string, nowMs: number): RuleBody | null {
  if (body.ruling === 'allow' || (body.expiresAtMs !== undefined && nowMs >= body.expiresAtMs)) {
    return null;
  }

  if (body.actors === undefined) {
    // With no actor listed, only a condition that reads the actor and nothing else names one.
    if (!isActorOnly(body)) {
      return null;
    }

    // Held by its own name, which no exception for a named actor lifts.
    if (isTrueFor(body, NEW_ACTOR)) {
      return toLimit(body, body.except?.filter((block) => block.actors === undefined) ?? []);
    }
  } else if (!body.actors.includes(actorID)) {
    return null;
  }

  return isActorOnly(body) && !isTrueFor(body, actorID) ? null : toLimitByName(body, actorID);
}

function isActorOnly(body: RuleBody): boolean {
  if (body.condition === undefined) {
    return false;
  }

  const checked = checkCondition({ cel: body.condition, note: body.note });

  return checked.ok && isReadingActorOnly(checked.view);
}

function isReadingActorOnly(view: ConditionView): boolean {
  return match(view)
    .with({ kind: 'all' }, (all) => all.parts.every((part) => isReadingActorOnly(part)))
    .with({ kind: 'any' }, (any) => any.parts.every((part) => isReadingActorOnly(part)))
    .with({ kind: 'not' }, (not) => isReadingActorOnly(not.part))
    .with({ kind: 'compare' }, (compare) => isActor(compare.subject))
    .with({ kind: 'in' }, (within) => isActor(within.subject))
    .with({ kind: 'text' }, (text) => isActor(text.subject))
    .with({ kind: 'size' }, (size) => isActor(size.subject))
    .with({ kind: 'present' }, (present) => isActor(present.subject))
    .with({ kind: 'each' }, () => false)
    .with({ kind: 'some' }, () => false)
    .with({ kind: 'code' }, () => false)
    .exhaustive();
}

function isActor(subject: Subject): boolean {
  return subject.kind === 'variable' && subject.name === 'actor';
}

// A condition that reads only the actor needs no action to judge it. One that errors asks, so it
// holds.
function isTrueFor(body: RuleBody, actorID: string): boolean {
  const result = evaluateCondition(
    { cel: body.condition ?? 'true', note: body.note },
    {
      operation: '',
      effects: [],
      cause: [],
      actor: actorID,
      args: {},
      contentArgs: 'all',
      destinations: [],
      atMs: 0,
      zone: null,
    },
  );

  return result.kind !== 'false';
}

function toLimit(body: RuleBody, blocks: MatchFields[]): RuleBody {
  const { actors: _, except: __, ...limit } = body;

  return blocks.length === 0 ? limit : { ...limit, except: blocks };
}

// Held by the named actor's name, so each exception made for that name applies too.
function toLimitByName(body: RuleBody, actorID: string): RuleBody | null {
  const blocks = (body.except ?? [])
    .filter((block) => block.actors === undefined || block.actors.includes(actorID))
    .map((block) => {
      const { actors: _, ...fields } = block;

      return fields;
    });

  // A block with nothing else lifts the rule off the actor altogether.
  const isLifted = blocks.some((block) =>
    Object.values(block).every((value) => value === undefined),
  );

  return isLifted ? null : toLimit(body, blocks);
}
