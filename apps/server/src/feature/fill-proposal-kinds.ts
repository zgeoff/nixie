import { mcpProposalKinds } from '@heynixie/mcp';
import { addedProposalKinds } from '@heynixie/proposals';

// Fills the kinds of proposal that the features add, with a kind staying while its feature is off,
// so a rebuild of the proposals table still folds the rows that an earlier run wrote. It runs before
// any part starts.
export function fillProposalKinds(): void {
  addedProposalKinds.set(mcpProposalKinds);
}
