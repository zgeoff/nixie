import type { CreateInput } from '../schema/create-input.ts';

export type ReturnOn = NonNullable<CreateInput['returnOn']>;

// How a new check's result comes back, or null for choices that conflict. A private report wakes no
// agent, and the user's own threads return to nobody.
export function pickReturnOn(
  asked: Pick<CreateInput, 'returnOn' | 'report'>,
  isAgent: boolean,
): ReturnOn | null {
  if (asked.report !== undefined || !isAgent) {
    return asked.returnOn === undefined || asked.returnOn === 'none' ? 'none' : null;
  }

  return asked.returnOn ?? 'wake';
}
