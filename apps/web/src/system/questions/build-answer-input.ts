import type { InputOf } from '@heynixie/contract';
import type { FieldChange } from './collect-edits.ts';
import type { Question } from './types.ts';

export interface GivenAnswer {
  readonly choice: string;
  readonly laterUntilMs?: number;
}

// What the card sends for an answer. Edits go only with a choice that takes them, and the note only
// with a reject or a later, because an approval takes none.
export function buildAnswerInput(
  question: Question,
  given: GivenAnswer,
  edits: readonly FieldChange[],
  note: string,
): InputOf<'kernel.answer'> {
  const words = note.trim();

  const takesEdits = question.choices.some(
    (choice) => choice.choice === given.choice && choice.takesEdits === true,
  );

  const takesNote = given.choice === 'reject' || given.choice === 'later';

  return {
    questionID: question.id,
    choice: given.choice,
    seenDescriptionVersion:
      question.description.kind === 'drawn' ? question.description.version : null,
    ...(takesEdits && edits.length > 0 ? { edits } : {}),
    ...(takesNote && words !== '' ? { note: words } : {}),
    ...(given.laterUntilMs === undefined ? {} : { laterUntilMs: given.laterUntilMs }),
  };
}
