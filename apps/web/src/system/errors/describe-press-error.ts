import { NoAnswerError } from '../act/no-answer-error.ts';
import { describeRequestError } from './describe-request-error.ts';

// How a press failed, after what the page says did not happen. A press with no answer may have
// happened, so it reads without those words.
export function describePressError(lead: string, error: unknown): string {
  const reason = describeRequestError(error);

  return error instanceof NoAnswerError ? reason : `${lead} ${reason}`;
}
