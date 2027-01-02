import { ActionFailureError } from '../../system/act/action-failure-error.ts';

export interface CardIssue {
  // the name of the field that nixie refused
  readonly field: string;
  readonly message: string;
}

// The field that nixie refused a card for, or null for a failure that no one field caused.
export function pickCardIssue(error: unknown): CardIssue | null {
  const result = error instanceof ActionFailureError ? error.result : null;
  const issue = result?.kind === 'invalid' ? result.issues[0] : undefined;

  return issue === undefined ? null : { field: String(issue.path[0]), message: issue.message };
}
