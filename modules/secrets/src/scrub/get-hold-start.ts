import type { FormPart, ValueForm } from './types.ts';

// Where the end of a text begins that could be the start of a form, or the text's length when none
// could. Only bytes that have yet to arrive can tell. It looks no further back than a form is long.
export function getHoldStart(text: string, forms: readonly ValueForm[], from: number): number {
  const longest = Math.max(0, ...forms.map((form) => form.maxLength));

  for (let start = Math.max(from, text.length - longest + 1); start < text.length; start += 1) {
    if (forms.some((form) => canRunPastEnd(form.parts, text, start))) {
      return start;
    }
  }

  return text.length;
}

// Whether the text from start on is the beginning of a form that is longer than what is left. It
// follows every way of writing the form at once, so its work grows with the form's length alone.
function canRunPastEnd(parts: readonly FormPart[], text: string, start: number): boolean {
  let places: ReadonlySet<number> = new Set([start]);

  for (const part of parts) {
    const after = collectPartEnds(part, text, places);

    if (after === 'past-end') {
      return true;
    }

    if (after.size === 0) {
      return false;
    }

    places = after;
  }

  return false;
}

// Each place where the part may end, from any of the given places. past-end when the text ends
// inside it.
function collectPartEnds(
  part: FormPart,
  text: string,
  places: ReadonlySet<number>,
): ReadonlySet<number> | 'past-end' {
  // a part that may be left out ends where it starts too
  const after = new Set<number>();

  if (part.upTo !== undefined) {
    for (const place of places) {
      after.add(place);
    }
  }

  let reached = places;

  for (let time = 0; time < (part.upTo ?? 1); time += 1) {
    const next = new Set<number>();

    for (const place of reached) {
      for (const way of part.ways) {
        const length = countMatching(way, text, place);

        if (length < way.length && place + length === text.length) {
          return 'past-end';
        }

        if (length === way.length) {
          next.add(place + length);
          after.add(place + length);
        }
      }
    }

    reached = next;
  }

  return after;
}

// How many bytes of one way of writing a part stand at a place.
function countMatching(way: readonly string[], text: string, place: number): number {
  let count = 0;

  while (count < way.length && way[count]?.includes(text[place + count] ?? 'none') === true) {
    count += 1;
  }

  return count;
}
