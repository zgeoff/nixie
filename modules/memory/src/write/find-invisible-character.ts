const invisible = /\p{Cf}/u;

export interface WrittenField {
  readonly name: string;
  readonly text: string;
}

export interface InvisibleCharacter {
  readonly field: string;

  // the character as U+ and its hexadecimal code point
  readonly character: string;

  // the 1-based place of the character in its field, counted in code points
  readonly position: number;
}

// The first invisible format character (Unicode category Cf) of the fields, such as a zero width
// space or a bidirectional override, which a reader of the memory cannot see.
export function findInvisibleCharacter(fields: readonly WrittenField[]): InvisibleCharacter | null {
  for (const field of fields) {
    const characters = field.text.match(/./gsu) ?? [];
    const position = characters.findIndex((character) => invisible.test(character));

    if (position !== -1) {
      const codePoint = characters[position]?.codePointAt(0) ?? 0;

      return {
        field: field.name,
        character: `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`,
        position: position + 1,
      };
    }
  }

  return null;
}
