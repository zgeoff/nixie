import type { JsonObject } from '@heynixie/kernel';

// An ID token with these claims. Its signature is invented, because nixie takes the token straight from
// Google and checks none.
export function buildIDToken(claims: JsonObject): string {
  const parts = [{ alg: 'RS256' }, claims].map((part) =>
    Buffer.from(JSON.stringify(part)).toString('base64url'),
  );

  return [...parts, 'signature-of-nobody'].join('.');
}
