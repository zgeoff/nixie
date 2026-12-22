import type { ChallengeReason } from '../finish-challenge';

// The line that a result carries when its tab shows a CAPTCHA or human check. It is nixie's own
// text and sits beside the page's text, never inside it, so a page cannot write or forge it.
export const challengeLine =
  'The tab shows a CAPTCHA or human check. A person must solve it: call computer.handover with a reason, and the user can take over the computer to solve it.';

const reasonLines: Record<ChallengeReason, string> = {
  not_configured: 'No captcha solver is configured, so nixie could not answer it.',
  unsupported: 'This check is one the solver does not answer.',
  failed: 'The solver failed to answer it.',
  timeout: 'The solver did not answer in time.',
  balance: 'The solver answered nothing because its balance is out; top it up.',
};

// The sentence that says why the solver left the challenge for a person.
export function challengeReasonLine(reason: ChallengeReason): string {
  return reasonLines[reason];
}
