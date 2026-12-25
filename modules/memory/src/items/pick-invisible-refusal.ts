import type { MemoryRefusal } from '../types.ts';

const invisible = /\p{Cf}/u;

export interface CheckedField {
  readonly name: string;
  readonly text: string;
}

// Refuses the first field that holds a format character no reader can see.
export function pickInvisibleRefusal(fields: readonly CheckedField[]): MemoryRefusal | null {
  for (const field of fields) {
    const characters = field.text.match(/./gsu) ?? [];
    const position = characters.findIndex((character) => invisible.test(character));
    const codePoint = characters[position]?.codePointAt(0);

    if (codePoint !== undefined) {
      const character = `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;

      return {
        kind: 'invisible-character',
        message: `${field.name} holds the invisible character ${character} at position ${position + 1}. Write it again without that character.`,
      };
    }
  }

  return null;
}
