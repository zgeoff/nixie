import { collectGroups } from '../../../system/utils/collect-groups.ts';
import { parseLines } from './parse-lines.ts';
import { splitFirstWord } from './split-first-word.ts';
import type { RuleInput } from './types.ts';

type Destinations = NonNullable<RuleInput['impact']>['destinations'];

type Place = Exclude<NonNullable<Destinations>, 'none'>[number];

// The places a rule names. Lines of one kind become one entry, a kind alone is any place of it, and
// nowhere on its own is no place outside nixie.
export function parsePlaceLines(text: string): Destinations {
  const lines = parseLines(text);

  if (lines.length === 0) {
    return undefined;
  }

  if (lines.length === 1 && lines[0]?.toLowerCase() === 'nowhere') {
    return 'none';
  }

  const places = lines.map((line) => splitFirstWord(line));

  const any = new Set(places.filter((place) => place.rest === '').map((place) => place.first));

  const listed = collectGroups(
    places.filter((place) => place.rest !== ''),
    (place) => place.first,
  );

  return [
    ...[...any].map((kind): Place => ({ kind })),
    ...[...listed].map(([kind, group]): Place => ({ kind, in: group.map((place) => place.rest) })),
  ];
}
