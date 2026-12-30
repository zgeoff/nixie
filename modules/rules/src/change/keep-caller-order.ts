import type { MatchFields, RuleBody } from '../types.ts';

// An edit as it is saved, with each list of callers that it leaves the same in its saved order. A
// rule reads its agents apart from its other callers, so writing one back can reorder them, and a new
// version for the order alone would take the rule out of its mandate.
export function keepCallerOrder(held: RuleBody, edited: RuleBody): RuleBody {
  return {
    ...keepBlockOrder(held, edited),
    ...(edited.except === undefined
      ? {}
      : {
          except: edited.except.map((block, index) => keepBlockOrder(held.except?.[index], block)),
        }),
  };
}

function keepBlockOrder<Block extends MatchFields>(
  held: MatchFields | undefined,
  edited: Block,
): Block {
  const before = held?.actors;
  const after = edited.actors;

  const isSameCallers =
    before !== undefined &&
    after !== undefined &&
    new Set(before).symmetricDifference(new Set(after)).size === 0;

  return isSameCallers ? { ...edited, actors: before } : edited;
}
