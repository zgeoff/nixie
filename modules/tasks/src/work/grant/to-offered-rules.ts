import { z } from 'zod';
import type { RuleProposal } from '../types.ts';

const words = z.array(z.string());

// What the card for a task asks the user, in words.
export const offeredRules = z.object({
  changes: words,
  mayStillAsk: words,
  refused: words,

  // The task's places that a rule refuses, and each kind of which it refuses every place.
  refusedPlaces: words,
  elsewhere: z.string(),
});

export type OfferedRules = z.infer<typeof offeredRules>;

export function toOfferedRules(proposal: RuleProposal | null): OfferedRules | null {
  return proposal === null
    ? null
    : {
        changes: [...proposal.changes],
        mayStillAsk: [...proposal.mayStillAsk],
        refused: [...proposal.refused],
        refusedPlaces: [...proposal.refusedPlaces],
        elsewhere: proposal.elsewhere,
      };
}
