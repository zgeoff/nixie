import type { PolicyInput } from '@heynixie/kernel';
import type { ConditionInput } from '../condition/types.ts';
import type { RuledAction, RuledPlace, RuledUse } from '../types.ts';

// What the policy read for the action in its own transaction: the lists each place is on, and the
// short ID of each thing it uses.
export interface ReadFacts {
  readonly places: readonly RuledPlace[];
  readonly contacts: readonly RuledPlace[] | 'any';
  readonly uses: readonly RuledUse[];
}

// An operation that declares no effects has its own name as its one effect. A condition never reads
// a content argument; when the operation marks none, every argument counts as content.
export function toRuledAction(
  input: PolicyInput,
  zone: string | null,
  read: ReadFacts,
): RuledAction {
  return {
    operation: input.operation,
    actorID: input.actor.id,
    effects: input.effects.length === 0 ? [input.operation] : input.effects,
    cause: input.cause,
    impact: {
      changesData: input.impact.changesData,
      undoable: input.impact.undoable,
      widensAccess: input.impact.widensAccess,
      destinations: read.places,
      contacts: read.contacts,
      ...(read.uses.length === 0 ? {} : { uses: read.uses }),
      ...(input.impact.price === undefined ? {} : { price: input.impact.price }),
    },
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
