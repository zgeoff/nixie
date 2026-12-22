import type { InputOf } from '@heynixie/contract';
import type { FieldChange } from './collect-edits.ts';
import type { Question } from './types.ts';

export interface GivenAnswer {
  readonly choice: string;
  readonly laterUntilMs?: number;
}

export interface FilledCard {
  // the version of the description that the user read
  readonly seenVersion: string | null;
  readonly edits: readonly FieldChange[];
  readonly note: string;
}

// What the card sends for an answer. Edits go only with a choice that takes them, and the note only
// with a reject or a later, because an approval takes none.
export function buildAnswerInput(
  question: Question,
  given: GivenAnswer,
  filled: FilledCard,
): InputOf<'kernel.answer'> {
  const words = filled.note.trim();

  const takesEdits = question.choices.some(
    (choice) => choice.choice === given.choice && choice.takesEdits === true,
  );

  const takesNote = given.choice === 'reject' || given.choice === 'later';

  return {
    questionID: question.id,
    choice: given.choice,
    seenDescriptionVersion: filled.seenVersion,
    ...(takesEdits && filled.edits.length > 0 ? { edits: filled.edits } : {}),
    ...(takesNote && words !== '' ? { note: words } : {}),
    ...(given.laterUntilMs === undefined ? {} : { laterUntilMs: given.laterUntilMs }),
  };
}
