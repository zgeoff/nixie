import { pickFirstWords } from '../propose/pick-first-words.ts';
import type { OperationArguments } from '../types.ts';
import type { KeptAnswer } from './types.ts';

// One key for alike actions, in any order: operation, effects, actor, causes, places, things used,
// command first words and whether there is a price. A rule that names an operation alone covers any
// use of it, so its key stops at causes, and one rejection counts against every approval beside it.
export function toAlikeKey(kept: KeptAnswer, taken: OperationArguments): string {
  const alone = [kept.operation, toSorted(kept.effects), kept.actor.id, toSorted(kept.causeTypes)];

  if (taken.isNamedAlone) {
    return JSON.stringify(alone);
  }

  const commands = Object.entries(kept.args).flatMap(([name, value]) =>
    taken.pins[name] === 'first-words' && typeof value === 'string'
      ? [JSON.stringify([name, pickFirstWords(value)])]
      : [],
  );

  return JSON.stringify([
    ...alone,
    toSortedPlaces(kept.destinations),
    kept.contacts === 'any' ? 'any' : toSortedPlaces(kept.contacts),
    toSorted(kept.uses.map((used) => JSON.stringify([used.type, used.id]))),
    toSorted(commands),
    typeof kept.price === 'number',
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
