import { MAX_NAME_CHARACTERS } from '@heynixie/tasks';

// What v2 refuses in a name: a line break, and any other character that moves or turns the text after it.
const CONTROLS = /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]+/gu;

// The name a v1 definition's task takes, since v2 refuses a name that an open task has. One that another task
// took gets a number after it, never one that makes a name some v1 definition has.
export function pickFreeName(
  name: string,
  taken: ReadonlySet<string>,
  planned: ReadonlySet<string>,
): string {
  const wanted = name.replaceAll(CONTROLS, ' ').trim();

  if (!taken.has(wanted)) {
    return wanted;
  }

  for (let number = 2; ; number += 1) {
    const numbered = addNumber(wanted, number);

    if (!taken.has(numbered) && !planned.has(numbered)) {
      return numbered;
    }
  }
}

function addNumber(name: string, number: number): string {
  const suffix = ` ${String(number)}`;

  // A cut can fall inside a character that takes 2 code units, and leave a half that is no text.
  const cut = name
    .slice(0, MAX_NAME_CHARACTERS - suffix.length)
    .replace(/[\uD800-\uDBFF]$/u, '')
    .trimEnd();

  return `${cut}${suffix}`;
}
