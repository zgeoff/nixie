import type { ContractInputs, PRFUnlock } from '@heynixie/contract';
import type { PRFAnswer } from '../lock/open-secret-key';

type Assertion = NonNullable<ContractInputs['vault']['reveal']['passkey']>;

export type PRFAnswerRead =
  | { readonly kind: 'answer'; readonly answer: PRFAnswer }
  | { readonly kind: 'no_prf' }
  | { readonly kind: 'mismatch' };

// The PRF answer that rides beside an assertion. It counts only for the credential that made the
// assertion, which the server has verified, so a PRF output of another passkey never opens a copy.
export function readPRFAnswer(
  assertion: Assertion | undefined,
  prf: PRFUnlock | undefined,
): PRFAnswerRead {
  if (prf === undefined || assertion === undefined) {
    return { kind: 'no_prf' };
  }

  if (prf.credentialID !== assertion.id) {
    return { kind: 'mismatch' };
  }

  return { kind: 'answer', answer: { credentialID: assertion.id, output: prf.output } };
}
