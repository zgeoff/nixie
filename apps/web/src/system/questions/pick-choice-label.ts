import type { Question } from './types.ts';

type Choice = Question['choices'][number];

type Drawing = Extract<Question['description'], { kind: 'drawn' }>['value'];

export function pickChoiceLabel(
  choice: Choice,
  drawing: Drawing | null,
  isSuggestion: boolean,
): string {
  if (choice.choice === 'approve') {
    return drawing?.approveLabel ?? choice.label;
  }

  return choice.choice === 'reject' && isSuggestion ? 'Not now' : choice.label;
}
