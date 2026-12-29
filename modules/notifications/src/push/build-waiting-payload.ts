import { APPROVALS_PAGE } from '../constants.ts';
import type { PushPayload } from '../types.ts';
import { fitPushPayload } from './fit-push-payload.ts';

export interface WaitingFacts {
  // What each thing that waits says of itself, in the order to show them.
  readonly texts: readonly string[];
  readonly isLoud: boolean;
  readonly origin: string;
}

// What the notice of the things that wait says: one line for each of them.
export function buildWaitingPayload(facts: WaitingFacts): PushPayload {
  return fitPushPayload({
    text: facts.texts.length === 0 ? 'Nothing waits for you now.' : facts.texts.join('\n'),
    link: new URL(APPROVALS_PAGE, facts.origin).href,
    isLoud: facts.isLoud,
  });
}
