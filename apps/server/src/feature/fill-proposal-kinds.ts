import { mcpProposalKinds } from '@heynixie/mcp';
import { addedProposalKinds } from '@heynixie/proposals';
import type { AddedProposalKind } from '@heynixie/proposals';

interface ProposalKindsConfig {
  readonly mcp?: unknown;
}

// Fills the kinds of proposal that the features add, and leaves out those of a feature that is off.
// It runs before any part starts, because the log's projections read the list from the first record.
export function fillProposalKinds(config: ProposalKindsConfig): void {
  const kinds: readonly AddedProposalKind[] = [
    ...(config.mcp === undefined ? [] : mcpProposalKinds),
  ];

  addedProposalKinds.set(kinds);
}
