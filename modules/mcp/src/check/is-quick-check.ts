import type { Schema } from '@cfworker/json-schema';
import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { collectPartsForSameValue } from './collect-parts-for-same-value.ts';
import type { FormNodes } from './types.ts';

// Each step checks one value against one part, in less than half a microsecond. An answer as large as
// nixie reads takes about 1 million against an ordinary form.
const MAX_STEPS = 10_000_000;

// Whether checking a value against a form ends within a few seconds. A short form can ask for years of
// work, such as one that holds itself twice, so this walks the way of the check and counts, and stops
// at the limit. It throws for a value too deep to walk.
export function isQuickCheck(form: FormNodes, value: JsonValue): boolean {
  return isWalkable(form.root, value, { form, known: new Map(), left: MAX_STEPS });
}

interface KnownPart {
  readonly steps: number;
  readonly forSameValue: readonly (Schema | boolean)[];
}

interface Walk {
  readonly form: FormNodes;
  readonly known: Map<Schema, KnownPart>;
  left: number;
}

function isWalkable(part: Schema | boolean, value: JsonValue, walk: Walk): boolean {
  if (typeof part === 'boolean') {
    return hasStepsLeft(walk, 1);
  }

  const known = walk.known.get(part) ?? learnPart(part, walk);

  if (
    !hasStepsLeft(walk, known.steps) ||
    !known.forSameValue.every((same) => isWalkable(same, value, walk))
  ) {
    return false;
  }

  if (typeof value !== 'object' || value === null) {
    return true;
  }

  return isList(value) ? isListWalkable(part, value, walk) : isObjectWalkable(part, value, walk);
}

function hasStepsLeft(walk: Walk, steps: number): boolean {
  walk.left -= steps;

  return walk.left >= 0;
}

// cfworker looks at about this many names of a part in one step.
const NAMES_PER_STEP = 4;

function learnPart(part: Schema, walk: Walk): KnownPart {
  const names = Object.values(part).reduce<number>(
    (sum, held: unknown) =>
      sum + (typeof held === 'object' && held !== null ? Object.keys(held).length : 0),
    0,
  );

  const known = {
    steps: 1 + Math.floor(names / NAMES_PER_STEP),
    forSameValue: collectPartsForSameValue(part, walk.form),
  };

  walk.known.set(part, known);

  return known;
}

function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

// cfworker compares about this many entries of a list in one step.
const COMPARISONS_PER_STEP = 25;

function isListWalkable(part: Schema, value: readonly JsonValue[], walk: Walk): boolean {
  if (
    part.uniqueItems === true &&
    !hasStepsLeft(walk, (value.length * countValues(value)) / COMPARISONS_PER_STEP)
  ) {
    return false;
  }

  const places = [...(part.prefixItems ?? []), ...(Array.isArray(part.items) ? part.items : [])];
  const items = Array.isArray(part.items) ? undefined : part.items;
  const others = [part.additionalItems, part.unevaluatedItems].filter((one) => one !== undefined);

  return value.every((entry, index) => {
    const place = places[index] ?? items;

    return (
      (place === undefined || isWalkable(place, entry, walk)) &&
      (index < places.length || others.every((one) => isEntryWalkable(one, entry, walk))) &&
      (part.contains === undefined || isEntryWalkable(part.contains, entry, walk))
    );
  });
}

function countValues(value: JsonValue): number {
  return typeof value === 'object' && value !== null
    ? Object.values(value).reduce<number>((sum, held) => sum + countValues(held), 1)
    : 1;
}

// cfworker may keep errors for each of these entries, so each counts for its room as well, and ten
// million steps then keep about 150 MB of them at most.
const STEPS_PER_ENTRY = 40;

function isEntryWalkable(part: Schema | boolean, entry: JsonValue, walk: Walk): boolean {
  return hasStepsLeft(walk, STEPS_PER_ENTRY) && isWalkable(part, entry, walk);
}

function isObjectWalkable(part: Schema, value: JsonObject, walk: Walk): boolean {
  const named = part.properties ?? {};
  const patterns = Object.values(part.patternProperties ?? {});
  const rest = part.additionalProperties ?? part.unevaluatedProperties;

  return Object.entries(value).every(([key, field]) => {
    const own = Object.hasOwn(named, key) ? named[key] : undefined;

    return (
      (own === undefined || isWalkable(own, field, walk)) &&
      (own !== undefined || rest === undefined || isEntryWalkable(rest, field, walk)) &&
      (part.propertyNames === undefined || isEntryWalkable(part.propertyNames, key, walk)) &&
      patterns.every((one) => isEntryWalkable(one, field, walk))
    );
  });
}
