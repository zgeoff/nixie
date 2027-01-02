import { ActionFailureError } from '../../system/act/action-failure-error.ts';

// The approval that a press waits for, or null when it failed for another reason or not at all.
export function pickQuestionID(error: unknown): string | null {
  return error instanceof ActionFailureError && error.result.kind === 'asked'
    ? error.result.questionID
    : null;
}
