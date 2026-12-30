import type { WebModule } from '../modules/types.ts';
import { parseURL } from '../utils/parse-url.ts';
import { pickField } from '../utils/pick-field.ts';
import type { AnswerResult, Question } from './types.ts';

// The address goes straight to the browser. Return an answer the card can keep in its cache.
export function openApprovedSignIn(
  modules: readonly WebModule<string>[],
  question: Question,
  answer: AnswerResult,
): AnswerResult {
  if (
    answer.kind !== 'answered' ||
    answer.result.kind !== 'done' ||
    !modules.some(
      (module) => module.signInOperations?.some((name) => name === question.operation) === true,
    )
  ) {
    return answer;
  }

  const address = pickField(answer.result.value, 'authorizeURL');

  // A retry can get the stored answer with a mark in place of the address.
  if (typeof address === 'string' && parseURL(address) !== null) {
    globalThis.location.assign(address);
  }

  return { ...answer, result: { ...answer.result, value: null } };
}
