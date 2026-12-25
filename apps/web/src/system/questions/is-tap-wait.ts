import type { Question } from './types.ts';

// Whether an approved action stopped for your passkey alone. Its attempt asked you itself and left
// nothing to fill in, so your tap is all that an answer can add.
export function isTapWait(question: Pick<Question, 'choices' | 'description' | 'reason'>): boolean {
  const reason = question.reason;
  const description = question.description;

  return (
    reason.kind === 'ruling' &&
    reason.sendID !== null &&
    question.choices.some((choice) => choice.choice === 'approve' && choice.takesEdits === true) &&
    description.kind === 'drawn' &&
    description.value.fields.length === 0
  );
}
