const LASTS_SECONDS = 12 * 60 * 60;

interface ClaimFacts {
  readonly pushOrigin: string;

  // Where nixie's pages are, for whoever runs the push service.
  readonly origin: string;
  readonly nowMs: number;
}

// The part of a push's signed token that nixie signs. A push service refuses one that lasts over a
// day.
export function buildPushClaims(facts: ClaimFacts): string {
  const head = { typ: 'JWT', alg: 'ES256' };

  const claims = {
    aud: facts.pushOrigin,
    exp: Math.floor(facts.nowMs / 1000) + LASTS_SECONDS,

    // The standard takes an https address here, and lets a sender leave it out.
    ...(facts.origin.startsWith('https:') ? { sub: facts.origin } : {}),
  };

  return [head, claims]
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.');
}
