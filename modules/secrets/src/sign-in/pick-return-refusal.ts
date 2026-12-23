import type { SignInFailure, SignInProvider, SignInReturn } from './types.ts';

interface ReturnFacts {
  readonly asked: Pick<SignInReturn, 'code' | 'error' | 'issuer'>;
  readonly provider: SignInProvider;
  readonly expiresAtMs: number;
  readonly nowMs: number;
}

// Why a return can't go on to the token site, or null. The issuer is judged before anything else that
// the return says, because tool servers share one return address, and a hostile one could otherwise be
// handed another provider's code.
export function pickReturnRefusal(facts: ReturnFacts): SignInFailure | null {
  const asked = facts.asked;
  const provider = facts.provider;

  if (facts.nowMs >= facts.expiresAtMs) {
    return 'expired';
  }

  const isFromProvider =
    asked.issuer === null ? provider.namesNoIssuer === true : asked.issuer === provider.issuer;

  if (!isFromProvider) {
    return 'wrong-issuer';
  }

  if (asked.error !== null) {
    return asked.error === 'access_denied' ? 'refused-by-you' : 'provider-refused';
  }

  return asked.code === null ? 'provider-refused' : null;
}
