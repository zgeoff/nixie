import invariant from 'tiny-invariant';
import { MAX_TEXT_CHANGES } from './constants.ts';
import type { TextChange, TextEdit, TextEditRefusal, TextEditResult } from './types.ts';

// Applies the whole edit, or none of it. An edit that would pass maxLength characters at any point is
// refused before that text is built, because 50 changes that each double a text would fill the memory.
export function applyTextEdit(text: string, edit: TextEdit, maxLength: number): TextEditResult {
  const changes = edit.changes ?? [];
  const append = edit.append ?? '';

  invariant(changes.length <= MAX_TEXT_CHANGES, 'the input of the operation caps the changes');

  if (edit.body !== undefined && (edit.changes !== undefined || edit.append !== undefined)) {
    return refuse({ kind: 'body-and-changes' });
  }

  let edited = edit.body ?? text;

  for (const [change, wanted] of changes.entries()) {
    const parts = splitAtMatches(edited, wanted.find);
    const replaceCount = parts.length - 1;

    if (replaceCount === 0) {
      return refuse({ kind: 'no-match', change });
    }

    if (wanted.all !== true) {
      const count = countMatches(edited, wanted.find);

      if (count > 1) {
        return refuse({ kind: 'many-matches', change, count });
      }
    }

    if (countCharacters(edited) + replaceCount * countAdded(wanted) > maxLength) {
      return refuse({ kind: 'too-long' });
    }

    // A replacement given to replaceAll reads $& and $1 in it as patterns.
    edited = parts.join(wanted.replace);
  }

  return countCharacters(edited) + countCharacters(append) > maxLength
    ? refuse({ kind: 'too-long' })
    : { kind: 'edited', text: `${edited}${append}` };
}

function refuse(refusal: TextEditRefusal): TextEditResult {
  return { kind: 'refused', refusal };
}

// Splitting at an empty text would cut between all the characters, and splitting at half an emoji would
// cut the emoji.
function splitAtMatches(text: string, find: string): readonly string[] {
  return find === '' || !find.isWellFormed() ? [text] : text.split(find);
}

// Counts matches that overlap too, which a split passes over.
function countMatches(text: string, find: string): number {
  let count = 0;
  let matchIndex = text.indexOf(find);

  while (matchIndex !== -1) {
    count += 1;
    matchIndex = text.indexOf(find, matchIndex + 1);
  }

  return count;
}

// An emoji takes two places in a string, and counts as one character.
function countCharacters(text: string): number {
  const wide = text.match(/[\u{10000}-\u{10FFFF}]/gu)?.length ?? 0;

  return text.length - wide;
}

function countAdded(change: TextChange): number {
  return countCharacters(change.replace) - countCharacters(change.find);
}
