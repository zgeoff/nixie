import type { ValueForm } from '../scrub/build-value-forms.ts';
import { scrubText } from '../scrub/scrub-text.ts';
import type { SecretScrub } from '../types.ts';
import type { LeavingRequest } from './types.ts';

export interface FillFacts {
  // the forms of the values being typed, and where their bindings let them go
  readonly forms: readonly ValueForm[];
  readonly origins: readonly string[];
  readonly scrub: SecretScrub;
}

// Why the browser must drop a request made during a fill, or null. The typed values may go to their
// own sites. Anywhere else they are refused, and any other secret nixie knows is refused everywhere.
export function findFillRefusal(facts: FillFacts, request: LeavingRequest): string | null {
  const origin = URL.parse(request.url)?.origin ?? '';
  const text = `${request.url}\n${request.text}`;
  const others = scrubText(text, facts.forms);

  if (others !== text && !facts.origins.includes(origin)) {
    return 'the request carries a secret to a site it is not for';
  }

  return facts.scrub.scrubText(others) === others
    ? null
    : 'the request carries another of nixie’s secrets';
}
