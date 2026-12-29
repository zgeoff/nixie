import type { PushPayload } from '../types.ts';
import { fitPushPayload } from './fit-push-payload.ts';

export interface MessageFacts {
  readonly noticeID: string;
  readonly text: string;

  // The path of nixie that a tap opens.
  readonly link: string;
  readonly origin: string;
}

// What the notice of one message says. Its own tag keeps every other notice from replacing it.
export function buildMessagePayload(facts: MessageFacts): PushPayload {
  return fitPushPayload({
    text: facts.text,
    link: new URL(facts.link, facts.origin).href,
    isLoud: true,
    tag: `nixie-message-${facts.noticeID}`,
  });
}
