import type { Question } from './types.ts';

type Choice = Question['choices'][number];

// The words on a choice's button. An approval says what it does when nixie drew words for it, and a rule
// that nixie suggests asks for nothing, so leaving it is no rejection.
export function pickChoiceLabel(
  choice: Choice,
  drawing: { readonly approveLabel?: string } | null,
  isSuggestion: boolean,
): string {
  if (choice.choice === 'approve') {
    return drawing?.approveLabel ?? choice.label;
  }

  return choice.choice === 'reject' && isSuggestion ? 'Not now' : choice.label;
}
