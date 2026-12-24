import { findHiddenCharacter } from '@heynixie/text-edit';
import type { EditInput } from '../schema/constants.ts';

// What the card of an edit can't show you as it is, in any of its boxes. The check of the finished file
// can't find it: a later change can take a hidden character out again, or join two halves of a character
// into a whole one that no box showed.
export function collectUnseenProblems(edit: EditInput): readonly string[] {
  const pieces: readonly (readonly [string, string | undefined])[] = [
    ['body', edit.body],
    ...(edit.changes ?? []).flatMap((change, index) => [
      [`find of change ${String(index + 1)}`, change.find] as const,
      [`replace of change ${String(index + 1)}`, change.replace] as const,
    ]),
    ['append', edit.append],
  ];

  return pieces.flatMap(([label, text]) => {
    const problem = text === undefined ? null : findUnseenProblem(text);

    return problem === null ? [] : [`${label}: ${problem}`];
  });
}

function findUnseenProblem(text: string): string | null {
  if (!text.isWellFormed()) {
    return 'the text holds half of a character. Write the whole character.';
  }

  const hidden = findHiddenCharacter(text);

  return hidden === null
    ? null
    : `line ${String(hidden.line)} holds ${hidden.codePoint}, a hidden or bidirectional control character`;
}
