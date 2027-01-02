import { APPROVALS_PAGE } from '../constants.ts';
import type { PushPayload, WaitingItem } from '../types.ts';
import { fitPushPayload } from './fit-push-payload.ts';

export interface WaitingFacts {
  // What waits, in the order to show it.
  readonly items: readonly Pick<WaitingItem, 'page' | 'text'>[];
  readonly isLoud: boolean;
  readonly origin: string;
}

// What the notice of the things that wait says: one line for each of them. A tap opens the page that
// every one of them names, and the approvals when they differ or one names none.
export function buildWaitingPayload(facts: WaitingFacts): PushPayload {
  const texts = facts.items.map((item) => item.text);

  const [page, ...others] = new Set(facts.items.map((item) => item.page));

  const shared = others.length === 0 ? page : undefined;

  return fitPushPayload({
    text: texts.length === 0 ? 'Nothing waits for you now.' : texts.join('\n'),
    link: new URL(shared ?? APPROVALS_PAGE, facts.origin).href,
    isLoud: facts.isLoud,
  });
}
