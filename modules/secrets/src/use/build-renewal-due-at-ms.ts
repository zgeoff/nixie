export interface RenewedToken {
  readonly gotAtMs: number;

  // Infinity for a sign-in that nobody uses, which holds no short-lived token
  readonly endsAtMs: number;
}

// A token with this much left or less is renewed before it is used.
const RENEW_BEFORE_MS = 5 * 60_000;

// A sign-in is renewed at least this often, though nobody uses it, so a provider that drops an idle
// refresh token never drops this one.
const RENEW_EVERY_MS = 7 * 24 * 60 * 60_000;

// When a token is next renewed: 5 minutes before it ends, and 7 days after it was got, as v1 did.
export function buildRenewalDueAtMs(token: RenewedToken): number {
  return Math.min(token.endsAtMs - RENEW_BEFORE_MS, token.gotAtMs + RENEW_EVERY_MS);
}
