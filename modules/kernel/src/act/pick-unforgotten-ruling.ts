import type { SubjectRef } from '../core-tier/types.ts';
import { FORGOTTEN_RULING_TEXT } from './constants.ts';
import { hasForgottenRead } from './has-forgotten-read.ts';
import type { FirstRuling } from './types.ts';

// The ruling as the log may keep it once a forget came during the action. A copy written now of what
// the forget erased would bring it back, so the ruling keeps its verdict and its credits alone, as a
// forget leaves one that was logged before it.
export function pickUnforgottenRuling(
  ruled: FirstRuling,
  erased: readonly SubjectRef[],
): FirstRuling {
  if (!hasForgottenRead(ruled.cardContacts.reads, erased)) {
    return ruled;
  }

  const credits = ruled.ruling.reason.credits;

  return {
    ruling: { ...ruled.ruling, reason: { text: FORGOTTEN_RULING_TEXT, credits } },
    cardContacts: { fields: [], contacts: [], reads: [] },
  };
}
