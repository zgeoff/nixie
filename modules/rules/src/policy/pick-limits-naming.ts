import type { ListedRule, RuleBody } from '../types.ts';

// Each rule in force that asks or refuses by naming the actor, in its actors or in its condition, as
// it holds an actor that no rule names yet: with no actors, and with no exception made for one.
export function pickLimitsNaming(
  rules: readonly Pick<ListedRule, 'body'>[],
  actorID: string,
  nowMs: number,
): RuleBody[] {
  return rules.flatMap((rule) =>
    rule.body !== null && isLimitNaming(rule.body, actorID, nowMs)
      ? [toUnnamedLimit(rule.body)]
      : [],
  );
}

function isLimitNaming(body: RuleBody, actorID: string, nowMs: number): boolean {
  if (body.ruling === 'allow' || (body.expiresAtMs !== undefined && nowMs >= body.expiresAtMs)) {
    return false;
  }

  // A condition reads who acts as actor, so it can hold one actor back without listing it.
  return (
    body.actors?.includes(actorID) === true ||
    (body.condition !== undefined && /\bactor\b/u.test(body.condition))
  );
}

function toUnnamedLimit(body: RuleBody): RuleBody {
  const { actors: _, except, ...limit } = body;
  const kept = except?.filter((block) => block.actors === undefined) ?? [];

  return kept.length === 0 ? limit : { ...limit, except: kept };
}
