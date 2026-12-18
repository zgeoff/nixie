import { scrubText } from '../scrub/scrub-text.ts';
import type { SecretScrub } from '../types.ts';
import type { HeldOnPage } from './create-typed-values.ts';
import type { LeavingRequest } from './types.ts';

export interface LeavingFacts {
  readonly held: readonly HeldOnPage[];
  readonly scrub: SecretScrub;
}

// Why the browser must drop a request, or null. Each typed value may go to its own sites alone, and
// any other secret nixie knows is refused everywhere.
export function findLeavingRefusal(facts: LeavingFacts, request: LeavingRequest): string | null {
  const origin = URL.parse(request.url)?.origin ?? '';
  let text = `${request.url}\n${request.text}`;

  for (const value of facts.held) {
    const left = scrubText(text, value.forms);

    if (left !== text && !value.origins.includes(origin)) {
      return 'the request carries a secret to a site it is not for';
    }

    text = left;
  }

  return facts.scrub.scrubText(text) === text
    ? null
    : 'the request carries another of nixie’s secrets';
}
