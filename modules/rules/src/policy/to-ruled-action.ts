import type { PolicyInput } from '@heynixie/kernel';
import type { ConditionInput } from '../condition/types.ts';
import type { RuledAction, RuledPlace } from '../types.ts';

// An operation that declares no effects has its own name as its one effect. A condition never reads
// a content argument; when the operation marks none, every argument counts as content.
export function toRuledAction(
  input: PolicyInput,
  zone: string,
  places: readonly RuledPlace[] = input.impact.destinations,
): RuledAction {
  return {
    operation: input.operation,
    actorID: input.actor.id,
    effects: input.effects.length === 0 ? [input.operation] : input.effects,
    cause: input.cause,
    impact: { ...input.impact, destinations: places },
    input: input.input,
    contentArgs: input.contentArgs === null ? 'all' : new Set(input.contentArgs),
    atMs: input.atMs,
    zone,
  };
}

export function toConditionInput(action: RuledAction): ConditionInput {
  return {
    operation: action.operation,
    effects: action.effects,
    cause: action.cause.map((ref) => ref.type),
    actor: action.actorID,
    args: action.input,
    contentArgs: action.contentArgs,
    destinations: action.impact.destinations.map((place) => place.id),
    atMs: action.atMs,
    zone: action.zone,
  };
}
