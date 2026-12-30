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

function pickLimit(body: RuleBody, actorID: string, nowMs: number): RuleBody | null {
  if (body.ruling === 'allow' || (body.expiresAtMs !== undefined && nowMs >= body.expiresAtMs)) {
    return null;
  }

  return body.actors?.includes(actorID) === true ? toLimitByName(body, actorID) : null;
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

function toLimit(body: RuleBody, blocks: MatchFields[]): RuleBody {
  const { actors: _, except: __, ...limit } = body;

  return blocks.length === 0 ? limit : { ...limit, except: blocks };
}
