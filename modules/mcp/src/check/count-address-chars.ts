import {
  encodePointer,
  ignoredKeyword,
  schemaArrayKeyword,
  schemaMapKeyword,
} from '@cfworker/json-schema';
import type { Schema } from '@cfworker/json-schema';
import { isRecord } from '@zgeoff/std';

// The length of the address that cfworker gives a form without one.
const BASE_CHARS = 'https://github.com/cfworker#'.length;

// The characters of every address that cfworker keeps for a form. It keeps a whole one for each part,
// which repeats each name on the way to it, and one more for each part around it with an address of its
// own. The count is never too low, and it builds none of them.
export function countAddressChars(form: Schema): number {
  return countFrom(form, { addresses: 1, chars: BASE_CHARS, base: BASE_CHARS });
}

interface Place {
  // How many addresses a part here has, and their length together.
  readonly addresses: number;
  readonly chars: number;

  // The length of the address that a reference here is read against.
  readonly base: number;
}

function countFrom(part: unknown, outer: Place): number {
  if (!isRecord(part)) {
    return typeof part === 'boolean' ? outer.chars : 0;
  }

  const place = toPlace(part['$id'], outer);

  const references = [part['$ref'], part['$recursiveRef'], part['$anchor']]
    .filter((reference) => typeof reference === 'string')
    .reduce((sum, reference) => sum + place.base + countEncoded(reference), 0);

  return Object.entries(part)
    .flatMap(([key, value]) => collectHeld(key, value))
    .reduce(
      (sum, held) =>
        sum +
        countFrom(held.part, { ...place, chars: place.chars + place.addresses * held.stepChars }),
      place.chars + references,
    );
}

function toPlace(id: unknown, outer: Place): Place {
  if (typeof id !== 'string') {
    return outer;
  }

  const base = outer.base + countEncoded(id);

  return { addresses: outer.addresses + 1, chars: outer.chars + base, base };
}

function countEncoded(text: string): number {
  return encodeURI(text.toWellFormed()).length;
}

interface HeldPart {
  readonly part: unknown;

  // What the step to it adds to an address.
  readonly stepChars: number;
}

// The parts that cfworker finds under a keyword.
function collectHeld(key: string, value: unknown): readonly HeldPart[] {
  if (Object.hasOwn(ignoredKeyword, key)) {
    return [];
  }

  const stepChars = encodePointer(key).length + 1;

  if (Array.isArray(value)) {
    return Object.hasOwn(schemaArrayKeyword, key)
      ? value.map((part: unknown, index) => ({
          part,
          stepChars: stepChars + String(index).length + 1,
        }))
      : [];
  }

  return Object.hasOwn(schemaMapKeyword, key) && isRecord(value)
    ? Object.entries(value).map(([name, part]) => ({
        part,
        stepChars: stepChars + encodePointer(name).length + 1,
      }))
    : [{ part: value, stepChars }];
}
