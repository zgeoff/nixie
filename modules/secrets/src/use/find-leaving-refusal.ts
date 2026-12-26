import { buildHostTexts } from '../scan/build-host-texts.ts';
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
  const text = `${request.url}\n${request.text}`;

  // Each value is looked for in the whole request: in base64, scrubbing one damages the one beside
  // it.
  const carried = facts.held.filter((value) => scrubText(text, value.forms) !== text);

  if (carried.some((value) => !value.origins.includes(origin))) {
    return 'the request carries a secret to a site it is not for';
  }

  // A site that a typed value is for has a host that no page chose.
  const isOwnSite = facts.held.some((value) => value.origins.includes(origin));

  if (!isOwnSite && buildHostTexts(request.url).some((host) => facts.scrub.isInHost(host))) {
    return 'the request names a host that holds one of nixie’s secrets';
  }

  // What is left once the values that may go are scrubbed holds only nixie's other secrets.
  const rest = scrubText(
    text,
    carried.flatMap((value) => value.forms),
  );

  return facts.scrub.scrubText(rest) === rest
    ? null
    : 'the request carries another of nixie’s secrets';
}
