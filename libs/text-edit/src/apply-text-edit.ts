import type { TextChange, TextEdit, TextEditRefusal, TextEditResult } from './types.ts';

// Applies the whole edit, or none of it. An edit that would pass maxLength characters at any point is
// refused before that text is built, because 50 changes that each double a text would fill the memory.
export function applyTextEdit(text: string, edit: TextEdit, maxLength: number): TextEditResult {
  const changes = edit.changes ?? [];
  const append = edit.append ?? '';

  if (edit.body !== undefined && (edit.changes !== undefined || edit.append !== undefined)) {
    return refuse({ kind: 'body-and-changes' });
  }

  let edited = edit.body ?? text;

  for (const [change, wanted] of changes.entries()) {
    const count = countMatches(edited, wanted.find);

    if (count === 0) {
      return refuse({ kind: 'no-match', change });
    }

    if (count > 1 && wanted.all !== true) {
      return refuse({ kind: 'many-matches', change, count });
    }

    if (edited.length + count * countAdded(wanted) > maxLength) {
      return refuse({ kind: 'too-long' });
    }

    // A replacement given to replaceAll reads $& and $1 in it as patterns.
    edited = edited.split(wanted.find).join(wanted.replace);
  }

  return edited.length + append.length > maxLength
    ? refuse({ kind: 'too-long' })
    : { kind: 'edited', text: `${edited}${append}` };
}

function refuse(refusal: TextEditRefusal): TextEditResult {
  return { kind: 'refused', refusal };
}

function countMatches(text: string, find: string): number {
  return find === '' ? 0 : text.split(find).length - 1;
}

function countAdded(change: TextChange): number {
  return change.replace.length - change.find.length;
}
