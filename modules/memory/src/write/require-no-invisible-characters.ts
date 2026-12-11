import { InvisibleCharacterError } from '../utils/error/invisible-character-error';
import type { WrittenField } from './find-invisible-character';
import { findInvisibleCharacter } from './find-invisible-character';

// A write that holds an invisible format character refuses, because removing it would change the
// memory without telling the user.
export function requireNoInvisibleCharacters(fields: readonly WrittenField[]): void {
  const found = findInvisibleCharacter(fields);

  if (found !== null) {
    throw new InvisibleCharacterError(found.field, found.character, found.position);
  }
}
