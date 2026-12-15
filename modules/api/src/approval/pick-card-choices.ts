import type { ProposalBody, SharedProposal } from '@heynixie/proposals';
import { pickProposalChoices } from '@heynixie/proposals';

// A card saved before a tool stopped offering rules can still have a rule hash.
export function pickCardChoices(
  row: SharedProposal,
  body: Pick<ProposalBody, 'ruleSentence'> | null,
  isFreshTap: boolean,
) {
  const hasRule = !isFreshTap && body !== null && body.ruleSentence !== null;

  return pickProposalChoices(row).filter((choice) => choice !== 'always_allow' || hasRule);
}
