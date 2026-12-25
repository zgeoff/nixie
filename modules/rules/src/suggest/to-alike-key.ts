import { pickFirstWords } from '../propose/pick-first-words.ts';
import type { OperationArguments } from '../types.ts';
import type { KeptAnswer } from './types.ts';

// The same text for two alike actions, whatever order each names things in: the same operation,
// effects, actor, causes, destinations, contacts, used things and first words of a command. Other
// arguments and the price stay out, save whether there is one and whether it is known.
export function toAlikeKey(kept: KeptAnswer, taken: OperationArguments): string {
  const commands = Object.entries(kept.args).flatMap(([name, value]) =>
    taken.pins[name] === 'first-words' && typeof value === 'string'
      ? [JSON.stringify([name, pickFirstWords(value)])]
      : [],
  );

  return JSON.stringify([
    kept.operation,
    toSorted(kept.effects),
    kept.actor.id,
    toSorted(kept.causeTypes),
    toSortedPlaces(kept.destinations),
    kept.contacts === 'any' ? 'any' : toSortedPlaces(kept.contacts),
    toSorted(kept.uses.map((used) => JSON.stringify([used.type, used.id]))),
    toSorted(commands),
    kept.price === null ? null : kept.price !== undefined,
  ]);
}

function toSorted(names: readonly string[]): readonly string[] {
  return [...new Set(names)].toSorted();
}

function toSortedPlaces(places: KeptAnswer['destinations']): readonly string[] {
  return toSorted(
    places.map((place) => JSON.stringify([place.kind, place.within ?? null, place.id])),
  );
}
