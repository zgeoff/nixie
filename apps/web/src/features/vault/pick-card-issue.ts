import { isOneOf } from '@zgeoff/std';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';

// the fields that say on the form why nixie refused them
const CARD_FIELDS = ['label', 'number', 'expiry', 'code'] as const;

export interface CardIssue {
  // the name of the field that nixie refused
  readonly field: (typeof CARD_FIELDS)[number];
  readonly message: string;
}

// The field that nixie refused a card for, or null for a failure that no field of the form can say.
export function pickCardIssue(error: unknown): CardIssue | null {
  const result = error instanceof ActionFailureError ? error.result : null;
  const issue = result?.kind === 'invalid' ? result.issues[0] : undefined;
  const field = issue?.path[0];

  return issue !== undefined && isOneOf(field, CARD_FIELDS)
    ? { field, message: issue.message }
    : null;
}
